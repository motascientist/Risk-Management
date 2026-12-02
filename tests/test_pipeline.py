"""Run: python tests/test_pipeline.py

The parts of the data pipeline that decide what a number means, pinned with cases measured in the real files:
telling a split from a crash, counting windows in market sessions, the share count in thousands, and the gate
that keeps a bad build from replacing a good one. No network, no data files: standard library only.
"""
import datetime as dt
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_data as B  # noqa: E402
import check_data as C  # noqa: E402

passed = 0


def same(name, got, want):
    global passed
    assert got == want, f"{name}: got {got!r}, want {want!r}"
    passed += 1


def near(name, got, want, tol=1e-9):
    global passed
    assert got is not None and abs(got - want) <= tol, f"{name}: got {got!r}, want {want!r}"
    passed += 1


# ---- the ex-mark inside COTAHIST's specification field
same("split mark", B.ex_flag("ON  EB  NM"), "EB")
same("income + split", B.ex_flag("CI  ERB"), "ERB")
same("dividend, class with a letter", B.ex_flag("PNA ED  N1"), "ED")
same("no mark", B.ex_flag("ON      NM"), "")
same("'ATZ' is an update, not an ex-mark", B.ex_flag("CI  ATZ"), "")
same("the class is never read as a mark", B.ex_flag("ED"), "")

# ---- the factor comes from the opening gap, rounded to a usual ratio when close to one
near("Sabesp 1:5, 29/04/2026", B.split_factor(33.40, 167.00), 0.2)
near("HGBS11 1:10, 12/05/2025", B.split_factor(19.78, 196.29), 0.1)
near("Hapvida 15:1, 06/06/2025", B.split_factor(40.00, 2.70), 15.0)
near("penny stock, 145 read as 150:1", B.split_factor(5.80, 0.04), 150.0)
near("10% bonus stays as measured", B.split_factor(90.91, 100.0), 0.9091)
near("ratio far from any usual one stays as measured", B.split_factor(3.40, 1.00), 3.4)


def obs(date, close, dismes="100", flag="", open_price=None):
    return (date, close, 1_000_000.0, open_price if open_price is not None else close, dismes, flag)


# ---- a split is adjusted; the last price is never touched
series, marks = B.adjust([obs(1, 165.0), obs(2, 167.0), obs(3, 32.99, "101", "EB", 33.40), obs(4, 33.15, "101", "EB")])
near("before the split, on today's share basis", series[1][1], 33.4)
near("after the split, untouched", series[3][1], 33.15)
same("the event is recorded", [(m["d"], round(m["f"], 4), m["kind"]) for m in marks], [(3, 0.2, "split")])

# ---- a crash is not: 26/10/2026, Magazine Luiza fell 58% with no mark and the same distribution number
series, marks = B.adjust([obs(1, 12.78), obs(2, 12.69), obs(3, 5.30, open_price=6.35), obs(4, 5.75)])
near("the fall stays in the series", series[2][1] / series[1][1] - 1, 5.30 / 12.69 - 1)
same("no event", marks, [])

# ---- marks pile up: the 'B' still on screen three days later is not a second split
series, marks = B.adjust([obs(1, 83.86), obs(2, 8.50, "168", "EB", 8.41), obs(3, 8.49, "169", "ERB", 8.44), obs(4, 8.46, "169", "ERB")])
same("one event, not two", len(marks), 1)
near("only the split is adjusted", series[0][1], 83.86 * 0.1)

# ---- a mark that changes while the distribution number does not is the same event still on screen
series, marks = B.adjust([obs(1, 10.0, "455", "EX"), obs(2, 10.1, "455", "EB"), obs(3, 10.2, "455", "")])
same("no new distribution number, no event", marks, [])

# ---- grouping, spin-off, and a share event too small to tell from an ordinary opening
series, marks = B.adjust([obs(1, 2.70), obs(2, 39.91, "117", "EG", 40.00)])
same("grouping", [(m["kind"], m["f"]) for m in marks], [("grouping", 15.0)])
near("old prices scaled up", series[0][1], 40.5)
same("spin-off", B.adjust([obs(1, 1.40), obs(2, 0.80, "122", "EC", 0.79)])[1][0]["kind"], "spinoff")
same("a 0.2% gap is not adjusted", B.adjust([obs(1, 10.0), obs(2, 10.05, "101", "EG", 10.02)])[1], [])
same("cash is never adjusted", B.adjust([obs(1, 10.0), obs(2, 9.0, "101", "ED", 9.0)])[1], [])

# ---- windows are counted in market sessions, not in the asset's own trades
calendar = list(range(1, 301))                                  # 300 sessions
daily = [(d, 100.0 + d, 1.0) for d in calendar]
near("12 months, traded every day", B.returns_of(daily, calendar)["r12m"], 400 / 148 - 1)
near("1 month", B.returns_of(daily, calendar)["r1m"], 400 / 379 - 1)
thin = [(d, 100.0 + d, 1.0) for d in calendar if d % 40 == 0 or d == 300]
same("thin trading: no trade near the session a year ago, no figure", B.returns_of(thin, calendar)["r12m"], None)
gap = [x for x in daily if x[0] not in (47, 48)]                # did not trade on the target day (48) nor the day before
near("the nearest earlier trade, within five sessions, counts", B.returns_of(gap, calendar)["r12m"], 400 / 146 - 1)
same("listed after the window started: no figure", B.returns_of(daily[100:], calendar)["r12m"], None)
same("window by date", [d for d, _, _ in B.window(daily, 298)], [298, 299, 300])

# ---- risk: annualized by the sessions covered, and nothing is dropped for being large
flat = [(d, 100.0 * (1.001 ** i), 1.0) for i, d in enumerate(range(1, 254))]
r = B.risk(flat, 252, [], 0.10)
near("252 daily gains of 0.1% make 28.6% a year", r["ret_ann"], 1.001 ** 252 - 1, 1e-9)
same("all sessions counted", r["sessions"], 252)
crash = flat[:200] + [(d, c * 0.4, v) for d, c, v in flat[200:]]
near("a 60% fall is the worst day, not noise", sorted([crash[i][1] / crash[i - 1][1] - 1 for i in range(1, len(crash))])[0], 0.4 * 1.001 - 1, 1e-9)
near("and it is the drawdown", B.risk(crash, 252, [], 0.10)["max_drawdown"], 0.4 * 1.001 - 1, 1e-6)
same("fewer than 60 sessions: no risk figures", B.risk(flat[:50], 49, [], 0.10), None)

# ---- share count reported in thousands (Vale, Itaú, Taesa): the company's own EPS is the yardstick
same("thousands", B.fix_share_scale((4_268_779, 4_268_779, 0), 13.8e9, 3.23)[1], "thousands (EPS check)")
same("units", B.fix_share_scale((12_888_732_761, 7_442_231_382, 5_446_501_379), 110.129e9, 8.54)[1], "units (EPS check)")
near("scaled", B.fix_share_scale((4_268_779, 4_268_779, 0), 13.8e9, 3.23)[0][0], 4_268_779_000)

# ---- names
same("company name", B.title_pt("BANCO DO BRASIL S.A."), "Banco do Brasil")
same("acronym kept", B.title_pt("WEG S.A."), "WEG")
same("unit composition is not a share count", B.clean_sector("Emp. Adm. Part. - Energia Elétrica"), "Energia Elétrica")


# ---- the gate: a good build passes; an older, thinner or half-written one does not
def build(folder, session="20261201", stocks=160, fiis=110, etfs=70, with_ratios=True):
    (folder / "a").mkdir(parents=True)
    items = []
    names = ["PETR4", "VALE3", "ITUB4"] + [f"AAA{i}3" for i in range(stocks - 3)]
    for t in names:
        items.append({"t": t, "k": "acao", "p": 10.0, "pe": 8.0 if with_ratios else None, "pb": None, "gr": -0.2, "bz": -0.1})
    for t in ["MXRF11"] + [f"FII{i}11" for i in range(fiis - 1)]:
        items.append({"t": t, "k": "fii", "p": 10.0, "dy": 0.1, "pb": 0.9})
    for t in ["BOVA11"] + [f"ETF{i}11" for i in range(etfs - 1)]:
        items.append({"t": t, "k": "etf", "p": 10.0})
    day = int(session)
    for i in items:
        detail = {"ticker": i["t"], "price": i["p"], "date": session, "history": {"d": [day - 1, day], "c": [9.9, 10.0]}}
        (folder / "a" / f"{i['t']}.json").write_text(json.dumps(detail), encoding="utf-8")
    meta = {"price_date": session, "counts": {}, "macro": {"selic": 0.1375, "cdi_12m": 0.143, "ipca_12m": 0.046, "ipca_plus": 0.0747}}
    (folder / "universe.json").write_text(json.dumps({"meta": meta, "items": items}), encoding="utf-8")
    days = list(range(day - 299, day + 1))
    (folder / "bench.json").write_text(json.dumps({"d": days, "ibov": [100.0] * 300, "cdi": [1.0] * 300}), encoding="utf-8")
    return {"meta": meta, "items": items}


today = dt.date(2026, 12, 2)
with tempfile.TemporaryDirectory() as tmp:
    good = Path(tmp) / "good"
    live = build(good)
    same("a good build passes", C.check(good, today=today), [])
    same("and passes against itself online", C.check(good, baseline=live, today=today), [])
    newer = {"meta": {**live["meta"], "price_date": "20261202"}, "items": live["items"]}
    same("older than what is online", C.check(good, baseline=newer, today=today), ["price date 20261201 is older than the one online (20261202)"])
    same("stale", C.check(good, today=dt.date(2026, 12, 20)), ["price date 2026-12-01 is 19 days from today"])
    same("nothing built", C.check(Path(tmp) / "none", today=today)[0][:22], "data files unreadable:")

    thin = Path(tmp) / "thin"
    build(thin, stocks=120)
    same("a source came back half empty", C.check(thin, today=today), ["acao: 120 assets, under the floor of 150"])
    same("and against what is online", C.check(thin, baseline=live, today=today)[-1], "acao: 120 against 160 online")

    bare = Path(tmp) / "bare"
    build(bare, with_ratios=False)
    same("stocks without their ratios", C.check(bare, today=today), ["acao: only 0 of 160 with pe or pb"])

    half = Path(tmp) / "half"
    build(half)
    (half / "a" / "VALE3.json").unlink()
    same("a row without its file", C.check(half, today=today), ["detail files and rows differ: 1 tickers"])
    mixed = Path(tmp) / "mixed"
    build(mixed)
    stale = json.loads((mixed / "a" / "VALE3.json").read_text(encoding="utf-8"))
    (mixed / "a" / "VALE3.json").write_text(json.dumps({**stale, "date": "20261130"}), encoding="utf-8")
    same("a file left from another build", C.check(mixed, today=today), ["VALE3: detail file is from another build"])

print(f"{passed} pipeline checks ok")
