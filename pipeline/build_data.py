"""Builds the app's data files from open sources: CVM, B3, Banco Central do Brasil and Tesouro Nacional.

Run:  python pipeline/build_data.py
Downloads go to pipeline/.cache (reused for the same day); output goes to app/data/, replaced only when the
whole build succeeds.
No third-party packages: standard library only.
"""
import bisect
import csv
import datetime as dt
import io
import json
import math
import os
import re
import shutil
import statistics
import sys
import time
import unicodedata
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "pipeline" / ".cache"
OUT = ROOT / "app" / "data"
NEW = ROOT / "app" / "data.new"                 # built here, then swapped in: a failed build never touches OUT
UA = {"User-Agent": "Mozilla/5.0 (open-data pipeline)"}
CVM = "https://dados.cvm.gov.br/dados"
BRT = dt.timezone(dt.timedelta(hours=-3))   # the market's clock; Brazil has had no daylight saving time since 2019
TODAY = dt.datetime.now(BRT).date()         # not the machine's date: a server in UTC is already in "tomorrow" at 21:00
Y = TODAY.year

MIN_VOLUME = 200_000          # average daily traded value (R$) over the last 21 sessions to enter the app
SESSIONS_YEAR = 252
BAZIN_YIELD = 0.06            # Décio Bazin's minimum dividend yield
GRAHAM_FACTOR = 22.5          # Benjamin Graham: P/E 15 x P/B 1.5

csv.field_size_limit(10**8)
sys.stdout.reconfigure(encoding="utf-8")


# ---------------------------------------------------------------- download

def fetch(url, name=None, max_age_h=20):
    """Downloads url into the cache unless a fresh copy exists. Returns the local path."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / (name or url.rsplit("/", 1)[-1])
    if path.exists() and time.time() - path.stat().st_mtime < max_age_h * 3600:
        return path
    part = path.with_suffix(".part")
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=180) as r, open(part, "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            if path.suffix.lower() == ".zip" and not zipfile.is_zipfile(part):
                raise ValueError("the server answered, but not with a zip file")   # an error page saved as data
            part.replace(path)
            print(f"  downloaded {path.name} ({path.stat().st_size / 1e6:.1f} MB)")
            return path
        except Exception as e:  # noqa: BLE001 - retried, then reported
            if attempt == 2:
                if path.exists():
                    print(f"  WARNING {url}: {e}; using cached copy")
                    return path
                raise
            time.sleep(5)


def fetch_optional(url, name=None, max_age_h=20):
    try:
        return fetch(url, name, max_age_h)
    except Exception as e:  # noqa: BLE001
        print(f"  skipped {url}: {e}")
        return None


def zip_csv(path, part):
    """Opens the CSV inside a CVM zip whose name contains `part` (latin-1, ';')."""
    z = zipfile.ZipFile(path)
    names = [n for n in z.namelist() if part in n]
    if not names:
        return iter(())
    return csv.DictReader(io.TextIOWrapper(z.open(names[0]), encoding="latin-1"), delimiter=";")


def num(s):
    try:
        return float(str(s).replace(",", "."))
    except (TypeError, ValueError):
        return None


def br_date(s):
    d, m, a = s.split("/")
    return dt.date(int(a), int(m), int(d))


# ---------------------------------------------------------------- B3 quotes (COTAHIST, fixed-width)

EX_FLAG = re.compile(r"E[ABCDGJRSX]{1,3}")
SHARE_EVENTS = set("BGXC")    # bonus or split, grouping, mixed rights, spin-off: more or fewer shares, no cash
USUAL_RATIOS = (2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250, 300, 400, 500, 1000)


def ex_flag(spec):
    """The ex-rights mark inside COTAHIST's specification field: 'ON  EB  NM' -> 'EB', 'CI  ERB' -> 'ERB'."""
    for token in spec.split()[1:]:
        if EX_FLAG.fullmatch(token):
            return token
    return ""


def split_factor(open_price, prev_close):
    """Price factor of a split, bonus or grouping. COTAHIST does not carry it, so it is measured: the opening
    price on the ex-date over the previous close, rounded to the nearest usual ratio (1:2 ... 1000:1) when
    within 8% of one. Sabesp, 29/04/2026: 33.40 / 167.00 = 0.2000, a 1-for-5 split."""
    f = open_price / prev_close
    k = max(f, 1 / f)
    if k >= 1.8:
        nearest = min(USUAL_RATIOS, key=lambda c: abs(math.log(k / c)))
        if abs(math.log(k / nearest)) <= math.log(1.08):
            return float(nearest) if f > 1 else 1 / nearest
    return f


def adjust(s):
    """Back-adjusts one security's closes for its share events. `s` is its observations in date order, each
    (date, close, volume, open, distribution number, ex-mark); returns [(date, close, volume)] and the events
    applied, oldest first. Prices before an event are multiplied by its factor, so the last close is untouched."""
    scale = [1.0] * len(s)                                    # what each close is multiplied by: later events only
    acc, marks = 1.0, []
    for i in range(len(s) - 1, 0, -1):
        scale[i] = acc
        date, close, _, open_price, dismes, flag = s[i]
        before = s[i - 1]
        if dismes == before[4] or before[1] <= 0:
            continue
        # An ex-mark stays in the file for about ten sessions and marks pile up ('EB', then 'ERB' when the
        # monthly income goes ex three days later): only the letters that were not there yesterday are today's
        # event. 'X' stands for more marks than the field holds and is taken as a share event.
        new = set(flag[1:]) - set(before[5][1:])
        if not SHARE_EVENTS & new:
            continue
        f = split_factor(open_price or close, before[1])
        if abs(f - 1) < 0.015:                                # inside an ordinary opening gap: nothing to adjust
            continue
        acc *= f
        marks.append({"d": date, "f": f, "kind": "grouping" if "G" in new else "spinoff" if "C" in new else "split"})
    if s:
        scale[0] = acc
    return [(d, c * k, v) for (d, c, v, _, _, _), k in zip(s, scale)], marks[::-1]


def read_quotes():
    """Daily closes for stocks (BDI 02), FIIs (BDI 12) and ETFs (BDI 14) on the cash market, adjusted for
    splits, bonuses and groupings. Returns the series, each ticker's info and its adjustment events.

    Three calendar years, so two full years of sessions exist on any day: with only last year and this one,
    every January the history would shrink to one year and the 12-month return would vanish for a week.

    A split is told from a crash by the file itself, not by the size of the move: on the ex-date the
    distribution number of the security (DISMES) changes and the specification carries an ex-mark. On
    26/10/2026 twelve stocks fell more than 50% with neither: those are real losses and stay in the series.

    Cash is not adjusted (dividends, interest on equity, FII income, amortization): returns are price-only.
    When cash goes ex on the same day as a share bonus, the opening gap includes it: a few percent, in the
    asset's favour."""
    rows = defaultdict(list)
    info = {}
    for year in (Y - 2, Y - 1, Y):
        path = fetch_optional(f"https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{year}.ZIP")
        if not path:
            continue
        z = zipfile.ZipFile(path)
        with z.open(z.namelist()[0]) as fh:
            for raw in io.TextIOWrapper(fh, encoding="latin-1"):
                if raw[:2] != "01" or raw[24:27] != "010":
                    continue
                bdi = raw[10:12]
                if bdi not in ("02", "12", "14"):
                    continue
                ticker = raw[12:24].strip()
                date = int(raw[2:10])
                factor = int(raw[210:217]) or 1
                close = int(raw[108:121]) / 100 / factor
                open_price = int(raw[56:69]) / 100 / factor
                volume = int(raw[170:188]) / 100
                spec = raw[39:49].strip()
                rows[ticker].append((date, close, volume, open_price, raw[242:245], ex_flag(spec)))
                info[ticker] = {"bdi": bdi, "short": raw[27:39].strip(), "spec": spec, "isin": raw[230:242]}
    series, events = {}, {}
    for t, s in rows.items():
        series[t], marks = adjust(sorted(s))
        if marks:
            events[t] = marks
    return series, info, events


def window(s, start):
    """The observations of a series from a session date on."""
    return s[bisect.bisect_left(s, (start,)):]


def close_before(s, calendar, back, slack=5):
    """The close `back` market sessions before the last one. An asset that did not trade on that day uses
    its nearest earlier trade, up to `slack` sessions before; with none there, None: it was not listed yet or
    trades too thinly for a '12 months' figure to mean twelve months."""
    if back + slack >= len(calendar):
        return None
    target, floor = calendar[-1 - back], calendar[-1 - back - slack]
    i = bisect.bisect_right(s, (target, math.inf, math.inf)) - 1
    return s[i][1] if i >= 0 and s[i][0] >= floor else None


# ---------------------------------------------------------------- macro

def read_macro():
    def sgs(code, days):
        # 'ultimos/N' is capped at 20 values (HTTP 400 above that), so ask for a date range instead
        start = (TODAY - dt.timedelta(days=days)).strftime("%d/%m/%Y")
        url = (f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json"
               f"&dataInicial={start}&dataFinal={TODAY:%d/%m/%Y}")
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers=UA)
                with urllib.request.urlopen(req, timeout=60) as r:
                    return [(br_date(x["data"]), float(x["valor"])) for x in json.load(r)]
            except Exception:  # noqa: BLE001 - retried, then raised: without these series nothing can be published
                if attempt == 2:
                    raise
                time.sleep(5)

    selic = [v for d, v in sgs(432, 60) if d <= TODAY][-1]          # SGS 432 runs ahead to the next Copom meeting
    cdi_all = [(d, v) for d, v in sgs(12, 800) if d <= TODAY]       # two years, for the benchmark line
    cdi_daily = [v for _, v in cdi_all][-SESSIONS_YEAR:]
    cdi_12m = math.prod(1 + v / 100 for v in cdi_daily) - 1
    ipca = sgs(433, 400)[-12:]
    ipca_12m = math.prod(1 + v / 100 for _, v in ipca) - 1

    path = fetch("https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/"
                 "resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv",
                 "tesouro_direto.csv")
    best = None
    with open(path, encoding="latin-1") as fh:
        for row in csv.DictReader(fh, delimiter=";"):
            if row["Tipo Titulo"] != "Tesouro IPCA+":
                continue
            base, due = br_date(row["Data Base"]), br_date(row["Data Vencimento"])
            years = (due - base).days / 365.25
            key = (base, -abs(years - 10))                        # most recent day, maturity closest to 10 years
            if best is None or key > best[0]:
                best = (key, num(row["Taxa Compra Manha"]) / 100, due, base)
    return {
        "selic": selic / 100, "cdi_12m": cdi_12m, "ipca_12m": ipca_12m, "ipca_month": ipca[-1][0].isoformat(),
        "ipca_plus": best[1], "ipca_plus_due": best[2].isoformat(), "ipca_plus_date": best[3].isoformat(),
    }, cdi_all


def cdi_index(cdi_all, dates):
    """Cumulative CDI on each trading date (yyyymmdd ints), starting at 1.0 on the first one."""
    days = [int(d.strftime("%Y%m%d")) for d, _ in cdi_all]
    acc, level = [], 1.0
    for _, rate in cdi_all:
        level *= 1 + rate / 100
        acc.append(level)
    out = []
    for d in dates:
        k = bisect.bisect_right(days, d) - 1
        out.append(acc[k] if k >= 0 else 1.0)
    base = out[0] or 1.0
    return [v / base for v in out]


# ---------------------------------------------------------------- companies (CVM)

def read_tickers():
    """Ticker -> company CNPJ and share class, from the latest FCA of each company."""
    latest = {}
    for year in (Y - 1, Y):
        path = fetch_optional(f"{CVM}/CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_{year}.zip")
        if not path:
            continue
        for row in zip_csv(path, "valor_mobiliario"):
            code = row["Codigo_Negociacao"].strip().upper()
            if not code or row["Mercado"] != "Bolsa":
                continue
            key = (row["Data_Referencia"], int(row["Versao"] or 0))
            if code not in latest or key >= latest[code][0]:
                latest[code] = (key, {"cnpj": row["CNPJ_Companhia"], "kind": row["Valor_Mobiliario"],
                                      "unit": row["Composicao_BDR_Unit"], "segment": row["Segmento"]})
    return {code: v[1] for code, v in latest.items()}


def read_companies():
    path = fetch(f"{CVM}/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv")
    out = {}
    with open(path, encoding="latin-1") as fh:
        for row in csv.DictReader(fh, delimiter=";"):
            if row["SIT"] == "ATIVO" or row["CNPJ_CIA"] not in out:
                out[row["CNPJ_CIA"]] = {"name": (row["DENOM_COMERC"] or row["DENOM_SOCIAL"]).strip(),
                                        "legal": row["DENOM_SOCIAL"].strip(), "sector": row["SETOR_ATIV"].strip()}
    return out


def read_statements(path, wanted):
    """Rows of DRE, BPP, DVA (consolidated, else individual) and share counts, latest version per period.

    Returns {cnpj: {"con"|"ind": {kind: {dt_refer: [row...]}}}, "shares": {dt_refer: (total, on, pn)}}.
    """
    data = defaultdict(lambda: {"con": defaultdict(dict), "ind": defaultdict(dict), "shares": {}})
    for kind in ("DRE", "BPA", "BPP", "DVA", "DFC_MI", "DFC_MD"):
        for scope in ("con", "ind"):
            versions = {}
            for row in zip_csv(path, f"_{kind}_{scope}_"):
                cnpj = row["CNPJ_CIA"]
                if cnpj not in wanted or row["CD_CONTA"].count(".") > 3:
                    continue
                if kind.startswith("DFC") and not row["CD_CONTA"].startswith("6.03"):
                    continue                                   # only financing activities are needed
                if kind == "BPA" and row["CD_CONTA"] not in ("1.01.01", "1.01.02"):
                    continue                                   # only cash and short-term investments are needed
                ref, ver = row["DT_REFER"], int(row["VERSAO"])
                if versions.get((cnpj, ref), -1) > ver:
                    continue
                if versions.get((cnpj, ref), -1) < ver:
                    versions[(cnpj, ref)] = ver
                    data[cnpj][scope][kind][ref] = []
                scale = 1000 if row["ESCALA_MOEDA"] == "MIL" and not row["CD_CONTA"].startswith("3.99") else 1
                data[cnpj][scope][kind][ref].append({
                    "code": row["CD_CONTA"], "desc": row["DS_CONTA"].strip(), "value": float(row["VL_CONTA"]) * scale,
                    "order": row["ORDEM_EXERC"], "start": row.get("DT_INI_EXERC", ""), "end": row["DT_FIM_EXERC"],
                    "fixed": row.get("ST_CONTA_FIXA", ""),
                })
    versions = {}
    for row in zip_csv(path, "composicao_capital"):
        cnpj, ref, ver = row["CNPJ_CIA"], row["DT_REFER"], int(row["VERSAO"])
        if cnpj in wanted and versions.get((cnpj, ref), -1) <= ver:
            versions[(cnpj, ref)] = ver
            total = int(row["QT_ACAO_TOTAL_CAP_INTEGR"] or 0) - int(row["QT_ACAO_TOTAL_TESOURO"] or 0)
            on = int(row["QT_ACAO_ORDIN_CAP_INTEGR"] or 0) - int(row["QT_ACAO_ORDIN_TESOURO"] or 0)
            pn = int(row["QT_ACAO_PREF_CAP_INTEGR"] or 0) - int(row["QT_ACAO_PREF_TESOURO"] or 0)
            data[cnpj]["shares"][ref] = (total, on, pn)
    return data


def merge_statements(into, new):
    """Adds the periods of one CVM file to another's (the quarterly forms of two calendar years)."""
    for cnpj, block in new.items():
        target = into.setdefault(cnpj, {"con": defaultdict(dict), "ind": defaultdict(dict), "shares": {}})
        for scope in ("con", "ind"):
            for kind, refs in block[scope].items():
                target[scope][kind].update(refs)
        target["shares"].update(block["shares"])
    return into


PAID = re.compile(r"dividend|capital pr[óo]prio|\bJCP\b", re.I)
MINORITY = re.compile(r"n[ãa]o[ -]controlador|minorit|\bSCPs?\b|\bSPEs?\b", re.I)  # SCP/SPE: partners in subsidiaries
PROFIT_CTRL = re.compile(r"^Atribu[íi]do a (S[óo]cios|Acionistas) d[ao] (Empresa )?Controladora", re.I)
PROFIT = re.compile(r"^(Lucro|Resultado|Preju[íi]zo).*(Per[íi]odo|Exerc[íi]cio)", re.I)
EQUITY = re.compile(r"^Patrim[ôo]nio L[íi]quido", re.I)


def pick(rows, order="ÚLTIMO", start=None):
    return [r for r in rows if r["order"] == order and (start is None or r["start"] == start)]


def profit_of(rows):
    """Profit attributable to controlling shareholders; falls back to the period's net profit.

    Some companies leave the controlling line at 0 while filling the consolidated total (Klabin, 2025-2026):
    a zero next to a non-zero total means 'not filled', not 'no profit'.
    """
    ctrl = [r for r in rows if r["code"].startswith("3.") and PROFIT_CTRL.match(r["desc"])]
    net = [r for r in rows if r["code"].startswith("3.") and PROFIT.match(r["desc"]) and r["code"].count(".") == 1]
    net_value = net[-1]["value"] if net else None
    if ctrl:
        value = min(ctrl, key=lambda r: r["code"].count("."))["value"]
        if value != 0 or not net_value:
            return value
    return net_value


def declared_eps(rows):
    """Basic earnings per share as reported by the company (3.99.01.xx, already in reais)."""
    vals = [r["value"] for r in rows if r["code"].startswith("3.99.01.") and r["value"]]
    return max(vals, key=abs) if vals else None


def fix_share_scale(shares, profit, eps):
    """Some companies report the share count in thousands (Vale, Itaú, Taesa) and the file has no scale field.
    The company's own EPS is the yardstick: computed EPS ~1000x the declared one means thousands."""
    if not shares or not shares[0]:
        return shares, None
    if eps and profit:
        ratio = abs(profit / shares[0]) / abs(eps)
        if 300 < ratio < 3000:
            return tuple(x * 1000 for x in shares), "thousands (EPS check)"
        return shares, "units (EPS check)"
    if shares[0] < 3_000_000:
        return tuple(x * 1000 for x in shares), "thousands (inferred: under 3 million)"
    return shares, "units (unchecked)"


def revenue_of(rows):
    r = [x for x in rows if x["code"] == "3.01"]
    return r[0]["value"] if r else None


def equity_of(rows):
    """Equity attributable to controlling shareholders: total equity minus non-controlling interests."""
    eq = [r for r in rows if r["code"].startswith("2.") and r["code"].count(".") == 1 and EQUITY.match(r["desc"])]
    if not eq:
        return None
    top = eq[0]
    minority = [r for r in rows if r["code"].startswith(top["code"] + ".") and "o Controladores" in r["desc"]]
    return top["value"] - (minority[0]["value"] if minority else 0)


def payouts_of(rows):
    """Dividends + interest on equity declared for the year (DVA, 'Remuneração de Capitais Próprios')."""
    parent = [r for r in rows if r["desc"].startswith("Remunera") and "Capitais Pr" in r["desc"]]
    if not parent:
        return None
    p = parent[0]["code"]
    kids = [r for r in rows if r["code"].startswith(p + ".") and r["code"].count(".") == p.count(".") + 1]
    total = sum(r["value"] for r in kids if r["desc"].startswith("Juros sobre o Capital") or r["desc"].startswith("Dividendos"))
    return total


def paid_of(rows):
    """Dividends + interest on equity PAID to the company's shareholders (cash flow, financing activities).

    Labels are free text, so lines are found by wording; payments to minority holders are left out, and a
    parent line is not summed together with its own children."""
    hits = [r for r in rows if r["code"].startswith("6.03.") and PAID.search(r["desc"]) and not MINORITY.search(r["desc"])]
    codes = {r["code"] for r in hits}
    hits = [r for r in hits if not any(r["code"].startswith(c + ".") for c in codes if c != r["code"])]
    total = -sum(r["value"] for r in hits)                    # payments are negative in the cash flow
    return total if hits and total > 0 else None


def dfc_rows(block, ref, order="ÚLTIMO", start=None):
    for kind in ("DFC_MI", "DFC_MD"):
        rows = pick(block.get(kind, {}).get(ref, []), order, start)
        if rows:
            return rows
    return []


def ebit_of(rows):
    """Operating profit (EBIT). Banks and insurers use another income statement and have no such line."""
    r = [x for x in rows if x["code"] == "3.05" and x["desc"].startswith("Resultado Antes do Resultado Financeiro")]
    return r[0]["value"] if r else None


def net_debt_of(bpa, bpp):
    """Loans and financing (short + long term) minus cash and short-term investments. None when the company
    does not use the standard chart of accounts (banks, insurers)."""
    debt = [r for r in bpp if r["code"] in ("2.01.04", "2.02.01") and r["desc"].startswith("Empréstimos e Financiamentos")]
    if not debt:
        return None
    cash = [r for r in bpa if r["code"] in ("1.01.01", "1.01.02")]
    return sum(r["value"] for r in debt) - sum(r["value"] for r in cash)


def annual_history(dfp_by_year, cnpj):
    """Revenue, profit and payouts of each fiscal year available (oldest first). Company totals, not per
    share: splits and groupings would distort a per-share series."""
    out = []
    for year in sorted(dfp_by_year):
        d = dfp_by_year[year]
        if cnpj not in d:
            continue
        scope = "con" if d[cnpj]["con"].get("DRE") else "ind"
        dre = d[cnpj][scope].get("DRE", {})
        if not dre:
            continue
        ref = max(dre)
        rows = pick(dre[ref])
        profit = profit_of(rows)
        if profit is None:
            continue
        paid = paid_of(dfc_rows(d[cnpj][scope], ref))
        if paid is None:
            declared = payouts_of(pick(d[cnpj][scope].get("DVA", {}).get(ref, [])))
            paid = declared if declared and declared > 0 else 0.0
        out.append({"y": ref[:4], "revenue": revenue_of(rows), "profit": profit, "paid": paid})
    return out[-5:]


# ---------------------------------------------------------------- display names

SMALL = {"de", "do", "da", "dos", "das", "e", "em", "para", "com", "a", "o"}
ACRONYMS = {"WEG", "AES", "EDP", "ISA", "OI", "CSU", "IRB", "TIM", "IMC", "BMG", "ABC", "ETF", "FII", "EUA", "USA", "ESG", "UNI",
            "IA", "CEA", "EMS", "AZ", "EZ", "IT", "BB", "XP", "BR", "CDI", "CRI", "CRA", "HSI", "VBI", "HY", "IPCA", "IMA", "GD",
            "II", "III", "IV", "VI", "VII", "VIII", "IX", "XI", "XII", "MG", "SP", "RJ", "PR", "RS", "SC", "CTEEP",
            "LBMA", "IDIV", "IFNC", "IMAT", "IMAB", "PIBB", "IBRX", "MSCI", "NTNB"}
SUFFIX = re.compile(r"[\s,.-]+(S[./]?\s?A\.?|S/A|LTDA\.?|HOLDING S\.?A\.?)$", re.I)
FIXES = {"Ishares": "iShares", "Ishare": "iShares", "Sp500": "S&P 500", "Bm&fbovespa": "BM&FBovespa", "Nasdaq": "Nasdaq"}


def title_pt(raw):
    """'BANCO DO BRASIL S.A.' -> 'Banco do Brasil'. Acronyms (no vowels, digits, or known) stay in capitals."""
    s = SUFFIX.sub("", raw.strip())
    words = []
    for i, w in enumerate(s.split()):
        low = w.lower()
        core = re.sub(r"[^A-Za-zÀ-ÿ0-9]", "", w)
        if i and low in SMALL:
            words.append(low)
        elif core.upper() in ACRONYMS or any(c.isdigit() for c in core) or (len(core) <= 4 and not re.search(r"[AEIOUÁÉÍÓÚÂÊÔÃÕ]", core.upper())):
            words.append(w.upper())
        else:
            words.append("-".join("'".join(q.capitalize() for q in p.split("'")) for p in w.split("-")))
    out = " ".join(words)
    for a, b in FIXES.items():
        out = re.sub(rf"\b{re.escape(a)}\b", b, out)
    return out


FII_JUNK = re.compile(r"FUNDO DE INVESTIMENTO IMOBILI[ÁA]RIO|FUNDO DE INVESTIMENTO|FDO\.? INV\.? IMOB\.?|"
                      r"RESPONSABIL\w*(\s+LIMITADA)?|RESP\.? LIMITADA|CLASSE [ÚU]NICA|\bDE COTAS\b|\b(FII|FIAGRO|RL|FI)\b", re.I)


def fii_name(raw):
    s = FII_JUNK.sub(" ", raw.upper())
    s = re.sub(r"\s+-\s+|\s+", " ", s).strip(" -")
    return title_pt(s) if len(s) >= 3 else title_pt(raw)


SECTORS = {"Bolsas de Valores/Mercadorias e Futuros": "Bolsas e Mercados", "Saneamento, Serv. Água e Gás": "Saneamento, Água e Gás",
           "Comércio (Atacado e Varejo)": "Comércio", "Construção Civil, Mat. Constr. e Decoração": "Construção Civil",
           "Serviços Transporte e Logística": "Transporte e Logística", "Máqs., Equip., Veíc. e Peças": "Máquinas e Veículos",
           "Máquinas, Equipamentos, Veículos e Peças": "Máquinas e Veículos", "Const. Civil, Mat. Const. e Decoração": "Construção Civil",
           "Metalurgia e Siderurgia": "Siderurgia e Metalurgia", "Intermediação Financeira": "Serviços Financeiros",
           "Extração Mineral": "Mineração", "Seguradoras e Corretoras": "Seguros", "Serviços Médicos": "Saúde",
           "Comunicação e Informática": "Tecnologia", "Farmacêutico e Higiene": "Farmacêutico", "Hospedagem e Turismo": "Turismo",
           "Agricultura (Açúcar, Álcool e Cana)": "Açúcar e Etanol", "Arrendamento Mercantil": "Arrendamento"}


def clean_sector(raw):
    s = re.sub(r"^Emp\. Adm\. Part\.\s*-\s*", "", (raw or "").strip())
    s = SECTORS.get(s, s)
    return "" if s.startswith("Sem Setor") or s == "Emp. Adm. Part." else s


def spark(closes, n=30):
    """The last n closes squeezed into 0..99, enough to draw the shape of a list sparkline."""
    tail = closes[-n:]
    lo, hi = min(tail), max(tail)
    if hi <= lo:
        return [50] * len(tail)
    return [round((c - lo) / (hi - lo) * 99) for c in tail]


def fundamentals(dfp_years, itr):
    """Per company: latest annual figures, trailing twelve months (LTM) and latest equity/shares."""
    out = {}
    cnpjs = set().union(*(d.keys() for d in dfp_years), itr.keys())
    for cnpj in cnpjs:
        annual = None
        for d in dfp_years:                                   # newest DFP year first
            if cnpj in d:
                scope = "con" if d[cnpj]["con"].get("DRE") else "ind"
                dre = d[cnpj][scope].get("DRE", {})
                if dre:
                    ref = max(dre)
                    rows = pick(dre[ref])
                    bpp = pick(d[cnpj][scope].get("BPP", {}).get(ref, []))
                    dva = pick(d[cnpj][scope].get("DVA", {}).get(ref, []))
                    profit = profit_of(rows)
                    shares, scale = fix_share_scale(d[cnpj]["shares"].get(ref), profit, declared_eps(rows))
                    bpa = pick(d[cnpj][scope].get("BPA", {}).get(ref, []))
                    annual = {"ref": ref, "scope": scope, "profit": profit, "revenue": revenue_of(rows),
                              "equity": equity_of(bpp), "payouts": payouts_of(dva), "shares": shares, "scale": scale,
                              "paid": paid_of(dfc_rows(d[cnpj][scope], ref)), "ebit": ebit_of(rows),
                              "net_debt": net_debt_of(bpa, bpp)}
                    break
        if not annual or annual["profit"] is None:
            continue
        f = {"year": annual["ref"][:4], "scope": annual["scope"], "profit_year": annual["profit"],
             "revenue_year": annual["revenue"], "payouts_year": annual["payouts"],
             "profit_ltm": annual["profit"], "revenue_ltm": annual["revenue"], "ltm_end": annual["ref"],
             "paid_ltm": annual["paid"], "paid_end": annual["ref"],
             "ebit_ltm": annual["ebit"], "net_debt": annual["net_debt"],
             "equity": annual["equity"], "equity_date": annual["ref"], "shares": annual["shares"],
             "share_scale": annual["scale"]}
        q = itr.get(cnpj)
        if q:
            scope = annual["scope"] if q[annual["scope"]].get("DRE") else ("con" if q["con"].get("DRE") else "ind")
            dre = q[scope].get("DRE", {})
            # Trailing twelve months = annual - same period a year before + period in course, so only the
            # quarters of the fiscal year right after the annual report count. The fiscal year starts the day
            # after that report: 1 January for most, 1 April for São Martinho, 1 July for BrasilAgro.
            fy = dt.date.fromisoformat(annual["ref"]) + dt.timedelta(days=1)
            try:
                start_now, start_before = fy.isoformat(), fy.replace(year=fy.year - 1).isoformat()
                refs = [r for r in dre if annual["ref"] < r < fy.replace(year=fy.year + 1).isoformat()]
            except ValueError:                                    # a fiscal year starting on 29 February
                refs = []
            if refs:
                ref = max(refs)
                now = profit_of(pick(dre[ref], "ÚLTIMO", start_now))
                before = profit_of(pick(dre[ref], "PENÚLTIMO", start_before))
                rev_now = revenue_of(pick(dre[ref], "ÚLTIMO", start_now))
                rev_before = revenue_of(pick(dre[ref], "PENÚLTIMO", start_before))
                if None not in (now, before):
                    f["profit_ltm"] = annual["profit"] - before + now
                    f["ltm_end"] = ref
                if None not in (rev_now, rev_before, annual["revenue"]):
                    f["revenue_ltm"] = annual["revenue"] - rev_before + rev_now
                paid_now = paid_of(dfc_rows(q[scope], ref, "ÚLTIMO", start_now)) or 0
                paid_before = paid_of(dfc_rows(q[scope], ref, "PENÚLTIMO", start_before)) or 0
                if annual["paid"] is not None or paid_now:
                    f["paid_ltm"] = max((annual["paid"] or 0) - paid_before + paid_now, 0) or None
                    f["paid_end"] = ref
                ebit_now = ebit_of(pick(dre[ref], "ÚLTIMO", start_now))
                ebit_before = ebit_of(pick(dre[ref], "PENÚLTIMO", start_before))
                if None not in (ebit_now, ebit_before, annual["ebit"]):
                    f["ebit_ltm"] = annual["ebit"] - ebit_before + ebit_now
                bpp = pick(q[scope].get("BPP", {}).get(ref, []))
                eq = equity_of(bpp)
                if eq is not None:
                    f["equity"], f["equity_date"] = eq, ref
                debt = net_debt_of(pick(q[scope].get("BPA", {}).get(ref, [])), bpp)
                if debt is not None:
                    f["net_debt"] = debt
            newer = [r for r in q["shares"] if r > annual["ref"]]     # a quarter older than the annual report adds nothing
            if newer:
                latest = q["shares"][max(newer)]
                base = f["shares"][0] if f["shares"] else None
                if base and latest[0]:
                    # same scale problem in the quarterly form: pick the factor that lands closest to the annual count
                    factor = min((1, 1000, 0.001), key=lambda k: abs(math.log(latest[0] * k / base)))
                    latest = tuple(int(x * factor) for x in latest)
                f["shares"] = latest
        out[cnpj] = f
    return out


# ---------------------------------------------------------------- FIIs (CVM monthly reports)

def read_fiis():
    """Latest monthly report per FII, plus the last 24 months of distributions, keyed by ISIN.

    Three calendar years: December's report only arrives in mid-January, so with two years the 12-month
    yield of every fund would be one month short, and hidden, for the first weeks of each year."""
    general, extra = {}, defaultdict(dict)
    for year in (Y - 2, Y - 1, Y):
        path = fetch_optional(f"{CVM}/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{year}.zip")
        if not path:
            continue
        for row in zip_csv(path, "_geral_"):
            key = (row["Data_Referencia"], int(row["Versao"] or 0))
            cnpj = row["CNPJ_Fundo_Classe"]
            if cnpj not in general or key >= general[cnpj][0]:
                general[cnpj] = (key, row)
        for row in zip_csv(path, "_complemento_"):
            cnpj, ref, ver = row["CNPJ_Fundo_Classe"], row["Data_Referencia"], int(row["Versao"] or 0)
            if extra[cnpj].get(ref, (-1,))[0] <= ver:
                extra[cnpj][ref] = (ver, row)
    out = {}
    for cnpj, (_, g) in general.items():
        isin = g["Codigo_ISIN"].strip()
        months = sorted(extra.get(cnpj, {}).items())
        if not isin or not months:
            continue
        last = months[-1][1][1]
        recent = [m[1][1] for m in months[-12:]]
        per_month = [{"m": ref[:7], "v": (num(row["Percentual_Dividend_Yield_Mes"]) or 0) * (num(row["Valor_Patrimonial_Cotas"]) or 0)}
                     for ref, (_, row) in months[-24:]]
        out[isin] = {
            "cnpj": cnpj, "name": fii_name(g["Nome_Fundo_Classe"]), "legal": g["Nome_Fundo_Classe"].strip(),
            "segment": g["Segmento_Atuacao"].strip(), "dist": per_month,
            "mandate": g["Mandato"].strip(), "management": g["Tipo_Gestao"].strip(), "admin": g["Nome_Administrador"].strip(),
            "ref": last["Data_Referencia"], "equity": num(last["Patrimonio_Liquido"]), "nav": num(last["Valor_Patrimonial_Cotas"]),
            "units": num(last["Cotas_Emitidas"]), "holders": num(last["Total_Numero_Cotistas"]),
            "fee_month": num(last["Percentual_Despesas_Taxa_Administracao"]),
            # distribution per unit, estimated as monthly yield on NAV x NAV per unit
            "dist_12m": sum((num(m["Percentual_Dividend_Yield_Mes"]) or 0) * (num(m["Valor_Patrimonial_Cotas"]) or 0) for m in recent),
            "months": len(recent),
        }
    return out


def read_etfs():
    """Index funds (ETFs) registered at CVM as 'FIIM' classes: name, net assets, manager."""
    path = fetch(f"{CVM}/FI/CAD/DADOS/registro_fundo_classe.zip")
    managers = {}
    for row in zip_csv(path, "registro_fundo.csv"):
        if row["Tipo_Fundo"] == "FIIM":
            managers[row["ID_Registro_Fundo"]] = row["Gestor"].strip()
    out = []
    for row in zip_csv(path, "registro_classe.csv"):
        if "FIIM" in row["Tipo_Classe"] and row["Situacao"].startswith("Em Funcionamento"):
            out.append({"name": row["Denominacao_Social"].strip(), "equity": num(row["Patrimonio_Liquido"]),
                        "equity_date": row["Data_Patrimonio_Liquido"], "manager": managers.get(row["ID_Registro_Fundo"], "")})
    return out


def norm(s):
    s = unicodedata.normalize("NFKD", s.upper())
    return "".join(c for c in s if c.isalnum())


# The B3 short name of the most traded ETFs matches several CVM funds ('ISHARES BOVA' fits four). A wrong
# name or net-assets figure is worse than none, so these are tied by hand to the start of the CVM name;
# an entry only counts when it points to exactly one registered class.
ETF_BY_HAND = {"BOVA11": "ISHARES IBOVESPA CLASSE", "BOVV11": "IT NOW IBOVESPA FUNDO", "DIVO11": "IT NOW IDIV FUNDO",
               "GOLD11": "TREND ETF LBMA OURO", "BITH11": "HASHDEX NASDAQ BITCOIN REFERENCE PRICE"}


def match_etf(ticker, short, etfs):
    """The CVM class of a B3 ETF, or None when the name leaves any doubt."""
    by_hand = ETF_BY_HAND.get(ticker)
    if by_hand:
        hits = [e for e in etfs if norm(e["name"]).startswith(norm(by_hand))]
        return hits[0] if len(hits) == 1 else None
    hits = [e for e in etfs if etf_matches(short, e["name"])]
    return hits[0] if len(hits) == 1 else None


# B3 gives the same code (BDI 14) to every listed fund unit that is not a FII: ETFs, but also Fiagros, FIPs,
# FIDCs and infrastructure funds. An item enters as an ETF only on positive evidence: a CVM index-fund class
# or the name of an ETF manager, and never when the name itself declares another kind of fund.
NOT_ETF = re.compile(r"\b(FIAGRO|FIDC|FIP|FII|FIRF|FIC)\b|INFRA|^FI |SPARTA", re.I)
ETF_BRAND = re.compile(r"ETF|ISHARE|IT ?NOW|TREND|^TRD |INVEST|HASH|BTG|^BP|^NU|SAFRA|B INDEX|^BB |EMPIRICUS|^XP|GALAXY|TEVA", re.I)


def is_etf(short, spec, fund):
    if spec.startswith("FIDC") or NOT_ETF.search(short):
        return False
    return fund is not None or bool(ETF_BRAND.search(short))


def etf_matches(short, cvm_name):
    """Every word of the B3 short name must appear in the CVM name, either inside it (accents and punctuation
    removed) or as a prefix of one of its words with at least 3/4 of the letters in common."""
    full, words = norm(cvm_name), [norm(w) for w in cvm_name.split()]
    tokens = [norm(t) for t in short.split() if len(norm(t)) >= 2]
    if not tokens:
        return False
    for t in tokens:
        if t in full:
            continue
        best = max((len(os.path.commonprefix([t, w])) / len(t) for w in words if w), default=0)
        if best >= 0.75:
            continue
        # 'BOVA' for 'IBOVESPA': the first three letters appear together and the rest follow in order
        if len(t) >= 4 and any(t[:3] in w and subsequence(t, w) for w in words):
            continue
        return False
    return True


def subsequence(short, word):
    it = iter(word)
    return all(ch in it for ch in short)


# ---------------------------------------------------------------- risk (from the 2023 Risk Management class project)

def risk(s, span, bench, cdi_12m):
    """Annualized volatility, max drawdown, 1-day historical VaR 95%, beta vs. the benchmark and Sharpe vs. CDI,
    over the observations given: the caller passes the last 252 market sessions. `span` is how many sessions
    lie between the first and the last observation, so an asset that skips days is not annualized as if it
    had traded on all of them."""
    dates, closes = [d for d, _, _ in s], [c for _, c, _ in s]
    rets = [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]
    rdates = dates[1:]
    if len(rets) < 60:
        return None
    vol = statistics.stdev(rets) * math.sqrt(SESSIONS_YEAR)            # 2023 code used sqrt(window): fixed
    growth = math.prod(1 + r for r in rets)
    ann = growth ** (SESSIONS_YEAR / max(span, len(rets))) - 1
    peak, mdd = closes[0], 0.0
    for c in closes:
        peak = max(peak, c)
        mdd = min(mdd, c / peak - 1)
    var95 = sorted(rets)[int(0.05 * len(rets))]
    beta = None
    if bench:
        b = dict(bench)
        pairs = [(r, b[d]) for r, d in zip(rets, rdates) if d in b]
        if len(pairs) >= 60:
            ra, rb = zip(*pairs)
            vb = statistics.variance(rb)
            beta = statistics.covariance(ra, rb) / vb if vb else None
    return {
        "vol": vol, "ret_ann": ann, "max_drawdown": mdd, "var95": var95, "beta": beta,
        "sharpe": (ann - cdi_12m) / vol if vol else None,                # 2023 code mixed daily return and annual rate: fixed
        "sessions": len(rets),
    }


def returns_of(s, calendar):
    """Price change over 21 and 252 market sessions, not over the asset's own last 21 or 252 trades."""
    def back(n):
        base = close_before(s, calendar, n)
        return s[-1][1] / base - 1 if base else None
    return {"r1m": back(21), "r12m": back(SESSIONS_YEAR)}


# ---------------------------------------------------------------- build

def main():
    t0 = time.time()
    print("Quotes (B3)…")
    quotes, qinfo, qevents = read_quotes()
    # Every window below is counted in market sessions, not in the asset's own trades: the last 21 trades of a
    # thinly traded fund can span three months, and "12 months" would then mean two years.
    calendar = sorted({d for s in quotes.values() for d, _, _ in s})
    session = {d: i for i, d in enumerate(calendar)}
    last_date = calendar[-1]
    month_start, year_start = calendar[-21], calendar[-SESSIONS_YEAR - 1]
    history_start, spark_start = calendar[-SESSIONS_YEAR * 2], calendar[-30]
    print("Macro (BCB, Tesouro)…")
    macro, cdi_all = read_macro()
    print("Companies (CVM)…")
    tickers = read_tickers()
    companies = read_companies()
    wanted = {v["cnpj"] for v in tickers.values()}
    dfp_by_year = {}
    # Annual reports are filed by reference year. This year's file holds the companies whose fiscal year ends
    # before December; last year's is empty until February-March. Seven files keep five full years on any day.
    for y in range(Y, Y - 7, -1):
        p = fetch_optional(f"{CVM}/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_{y}.zip", max_age_h=24 * 30 if y < Y - 1 else 20)
        if p:
            dfp_by_year[y] = read_statements(p, wanted)
    dfp = [dfp_by_year[y] for y in sorted(dfp_by_year, reverse=True)[:3]]
    itr = {}
    for y in (Y - 1, Y):                                      # in January-April the latest quarters are last year's
        p = fetch_optional(f"{CVM}/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_{y}.zip")
        if p:
            merge_statements(itr, read_statements(p, wanted))
    funda = fundamentals(dfp, itr)
    print("FIIs and ETFs (CVM)…")
    fiis = read_fiis()
    etfs = read_etfs()

    bench_series = quotes.get("BOVA11", [])
    bench = []
    for i in range(1, len(bench_series)):
        bench.append((bench_series[i][0], bench_series[i][1] / bench_series[i - 1][1] - 1))

    shutil.rmtree(NEW, ignore_errors=True)
    (NEW / "a").mkdir(parents=True)

    universe, skipped = [], defaultdict(int)
    for ticker, s in quotes.items():
        inf = qinfo[ticker]
        if s[-1][0] != last_date:
            skipped["not traded on the last session"] += 1
            continue
        avg_vol = sum(v for _, _, v in window(s, month_start)) / 21
        if avg_vol < MIN_VOLUME:
            skipped["low liquidity"] += 1
            continue
        hist, year = window(s, history_start), window(s, year_start)
        price = s[-1][1]
        returns = returns_of(s, calendar)
        item = {"t": ticker, "p": price, "d1": s[-1][1] / s[-2][1] - 1 if len(s) > 1 else None,
                "liq": avg_vol, "sp": spark([c for _, c, _ in window(s, spark_start)]), **returns}
        detail = {"ticker": ticker, "price": price, "date": str(last_date), "liquidity": avg_vol,
                  "history": {"d": [d for d, _, _ in hist], "c": [round(c, 4) for _, c, _ in hist]},
                  "returns": returns,
                  "risk": risk(year, session[year[-1][0]] - session[year[0][0]], bench, macro["cdi_12m"])}
        adjusted = [e for e in qevents.get(ticker, []) if e["d"] > hist[0][0]]
        if adjusted:
            detail["adjustments"] = adjusted             # splits and groupings inside the history shown

        if inf["bdi"] == "02":
            tk = tickers.get(ticker)
            if not tk:
                skipped["stock without FCA ticker"] += 1
                continue
            comp = companies.get(tk["cnpj"], {})
            f = funda.get(tk["cnpj"])
            name, sector = title_pt(comp.get("name") or inf["short"]), clean_sector(comp.get("sector"))
            item.update(k="acao", n=name, s=sector)
            detail.update(kind="acao", name=name, legal=comp.get("legal", ""), sector=sector, segment=tk["segment"],
                          share_class=tk["kind"], cnpj=tk["cnpj"], annual=annual_history(dfp_by_year, tk["cnpj"]))
            per_unit = 1
            if inf["spec"].startswith("UNT"):
                # "1 KLBN3 + 4 KLBN4" or "1 ON / 2 PN": drop the tickers first, or their digits get summed too
                digits = [int(x) for x in re.findall(r"\d+", re.sub(r"\b[A-Z]{4}\d{1,2}\b", " ", tk["unit"] or ""))]
                if not digits:
                    skipped["unit without composition"] += 1
                    continue
                per_unit = sum(digits)
                detail["unit_composition"] = tk["unit"]
            if f and f["shares"] and f["shares"][0] > 0:
                shares, scale = f["shares"][0], f["share_scale"]
                if scale == "units (unchecked)" and f["equity"] and price / per_unit * shares / f["equity"] < 0.02:
                    # no EPS to check against, and a market value under 2% of book is not a real price: thousands
                    shares, scale = shares * 1000, "thousands (inferred: market value vs. equity)"
                eps = f["profit_ltm"] / shares * per_unit
                bvps = f["equity"] / shares * per_unit if f["equity"] else None
                payout, payout_src = (f["paid_ltm"], "paid_ltm") if f.get("paid_ltm") else (f["payouts_year"], "declared_year")
                dps = payout / shares * per_unit if payout else 0.0
                graham = math.sqrt(GRAHAM_FACTOR * eps * bvps) if eps > 0 and bvps and bvps > 0 else None
                bazin = dps / BAZIN_YIELD if dps > 0 else None
                val = {
                    "eps": eps, "bvps": bvps, "dps": dps, "dps_source": payout_src if payout else None,
                    "pe": price / eps if eps > 0 else None,
                    "pb": price / bvps if bvps and bvps > 0 else None, "dy": dps / price if price else None,
                    "roe": f["profit_ltm"] / f["equity"] if f["equity"] and f["equity"] > 0 else None,
                    "margin": f["profit_ltm"] / f["revenue_ltm"] if f["revenue_ltm"] else None,
                    "graham": graham, "bazin": bazin,
                }
                detail["fundamentals"] = {**f, "shares": shares, "share_scale": scale, "per_unit": per_unit}
                # values no real listed stock shows mean the source is inconsistent: show nothing rather than garbage
                broken = ((val["pb"] is not None and val["pb"] < 0.02) or (val["pe"] is not None and val["pe"] < 0.5)
                          or (val["dy"] or 0) > 0.5)
                if broken:
                    detail["data_warning"] = "Dados da CVM inconsistentes para esta empresa (quantidade de ações ou balanço)."
                    skipped["stock with inconsistent statements"] += 1
                else:
                    detail["valuation"] = val
                    item.update(pe=val["pe"], pb=val["pb"], dy=val["dy"], roe=val["roe"], mc=price / per_unit * shares,
                                gr=price / graham - 1 if graham else None, bz=price / bazin - 1 if bazin else None)
            else:
                skipped["stock without statements"] += 1
        elif inf["bdi"] == "12":
            fii = fiis.get(inf["isin"])
            item.update(k="fii", n=fii["name"] if fii else fii_name(inf["short"]), s=fii["segment"] if fii else "")
            detail.update(kind="fii", name=item["n"], segment=item["s"])
            if fii:
                pvp = price / fii["nav"] if fii["nav"] else None
                dy = fii["dist_12m"] / price if fii["months"] >= 12 and price else None
                detail["fii"] = {**fii, "pvp": pvp, "dy_12m": dy}
                item.update(pb=pvp, dy=dy, mc=fii["equity"])
        else:
            # tie to the CVM class by the B3 short name (e.g. 'ISHARE SP500' -> 'ISHARES S&P 500 ...'); any doubt = no match
            fund = match_etf(ticker, inf["short"], etfs)
            if not is_etf(inf["short"], inf["spec"], fund):
                skipped["listed fund not confirmed as an ETF"] += 1
                continue
            item.update(k="etf", n=title_pt(inf["short"]), s="")
            detail.update(kind="etf", name=item["n"])
            if fund:
                detail["etf"] = fund
                # the legal name ends in boilerplate ("... CLASSE DE ÍNDICE - RESPONSABILIDADE LIMITADA"), sometimes glued to the name
                item["n"] = detail["name"] = title_pt(re.split(r"\s*CLASSE DE|\s+CLASSE|\s+FUNDO|\s+-\s+", fund["name"])[0])
                item["mc"] = fund["equity"]

        rk = detail["risk"]
        if rk:
            item.update(vol=rk["vol"], beta=rk["beta"])
        universe.append(item)
        with open(NEW / "a" / f"{ticker}.json", "w", encoding="utf-8") as fh:
            json.dump(tidy(detail), fh, ensure_ascii=False, separators=(",", ":"))

    meta = {"generated_at": dt.datetime.now(BRT).isoformat(timespec="seconds"), "price_date": str(last_date),
            "macro": macro, "counts": {k: sum(1 for u in universe if u["k"] == k) for k in ("acao", "fii", "etf")},
            "skipped": dict(skipped), "params": {"min_volume": MIN_VOLUME, "bazin_yield": BAZIN_YIELD,
                                                 "graham_factor": GRAHAM_FACTOR, "benchmark": "BOVA11"}}
    with open(NEW / "universe.json", "w", encoding="utf-8") as fh:
        json.dump(tidy({"meta": meta, "items": sorted(universe, key=lambda x: -x["liq"])}), fh,
                  ensure_ascii=False, separators=(",", ":"))
    bdates = [d for d, _, _ in bench_series][-SESSIONS_YEAR * 2:]
    with open(NEW / "bench.json", "w", encoding="utf-8") as fh:    # reference lines: Ibovespa (BOVA11) and CDI
        json.dump(tidy({"d": bdates, "ibov": [round(c, 4) for _, c, _ in bench_series][-SESSIONS_YEAR * 2:],
                        "cdi": cdi_index(cdi_all, bdates)}), fh, separators=(",", ":"))
    swap(NEW, OUT)
    print(f"Done in {time.time() - t0:.0f}s · price date {last_date} · {meta['counts']} · skipped {dict(skipped)}")


def swap(new, live):
    """Puts the finished build in place of the previous one. A local server may hold a file open for an
    instant (Windows refuses the rename then), so the move is retried before giving up."""
    old = live.with_name(live.name + ".old")
    for attempt in range(10):
        try:
            shutil.rmtree(old, ignore_errors=True)
            if live.exists():
                live.rename(old)
            new.rename(live)
            shutil.rmtree(old, ignore_errors=True)
            return
        except PermissionError:
            if attempt == 9:
                raise
            time.sleep(1)


def tidy(o):
    """Rounds floats to keep the JSON small and turns NaN/inf into null (JSON.parse rejects them)."""
    if isinstance(o, float):
        return round(o, 6) if math.isfinite(o) else None
    if isinstance(o, dict):
        return {k: tidy(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [tidy(v) for v in o]
    return o


if __name__ == "__main__":
    main()
