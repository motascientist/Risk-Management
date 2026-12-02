"""Gate between building the data and publishing it: refuses a build that is broken, thin or older than
what is already online.

Run:  python pipeline/check_data.py [--baseline <url or path of the universe.json that is live>]
Exit code 1 lists what is wrong. Standard library only.

The thresholds are floors far below a normal day (216 stocks, 142 FIIs and 109 ETFs on 01/12/2026): they are
there to catch a source that came back empty or half-read, not to judge the market.
"""
import datetime as dt
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "app" / "data"
BRT = dt.timezone(dt.timedelta(hours=-3))

MIN_COUNT = {"acao": 150, "fii": 100, "etf": 60}
MIN_SHARE = {                       # share of each kind that must carry the figure the screens are built on
    "acao": ("pe", "pb", 0.80),     # a stock with P/E or P/B: 97% on a normal day
    "fii": ("dy", "pb", 0.75),      # a FII with yield or P/B: 94% on a normal day
}
ANCHORS = ("PETR4", "VALE3", "ITUB4", "BOVA11", "MXRF11")
MAX_AGE_DAYS = 10                   # the longest gap between sessions is a holiday week
RANGES = {"selic": (0.0, 0.5), "cdi_12m": (0.0, 0.5), "ipca_12m": (-0.05, 0.5), "ipca_plus": (0.0, 0.25)}


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def read_baseline(source):
    """The universe.json that is live, from a URL or a file; None when there is none yet (first publish)."""
    try:
        if source.startswith("http"):
            req = urllib.request.Request(source, headers={"User-Agent": "Mozilla/5.0 (data check)", "Cache-Control": "no-cache"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        return load(source)
    except Exception as e:  # noqa: BLE001 - no baseline is a valid state, reported by the caller
        print(f"  no baseline ({e})")
        return None


def check(data=DATA, baseline=None, today=None):
    """Returns the list of problems; empty means the build can be published."""
    problems = []
    today = today or dt.datetime.now(BRT).date()
    try:
        universe = load(data / "universe.json")
        bench = load(data / "bench.json")
    except Exception as e:  # noqa: BLE001
        return [f"data files unreadable: {e}"]
    meta, items = universe["meta"], universe["items"]
    by_ticker = {i["t"]: i for i in items}

    # 1. the session: a real date, not in the future, not stale
    try:
        session = dt.datetime.strptime(str(meta["price_date"]), "%Y%m%d").date()
        age = (today - session).days
        if age < 0 or age > MAX_AGE_DAYS:
            problems.append(f"price date {session} is {age} days from today")
    except ValueError:
        problems.append(f"price date {meta['price_date']!r} is not a date")

    # 2. size and coverage
    for kind, floor in MIN_COUNT.items():
        n = sum(1 for i in items if i["k"] == kind)
        if n < floor:
            problems.append(f"{kind}: {n} assets, under the floor of {floor}")
    for kind, (a, b, floor) in MIN_SHARE.items():
        rows = [i for i in items if i["k"] == kind]
        got = sum(1 for i in rows if i.get(a) is not None or i.get(b) is not None)
        if rows and got / len(rows) < floor:
            problems.append(f"{kind}: only {got} of {len(rows)} with {a} or {b}")
    for t in ANCHORS:
        if t not in by_ticker:
            problems.append(f"{t} is missing")
    petr = by_ticker.get("PETR4", {})
    if petr and (petr.get("gr") is None or petr.get("bz") is None):
        problems.append("PETR4 has no fair price from the two models")

    # 3. macro series inside plausible ranges
    for key, (lo, hi) in RANGES.items():
        v = meta["macro"].get(key)
        if v is None or not lo < v < hi:
            problems.append(f"macro {key} = {v}")

    # 4. every row has its detail file, of the same session and price, and nothing is left over
    files = {p.stem for p in (data / "a").glob("*.json")}
    if files != set(by_ticker):
        problems.append(f"detail files and rows differ: {len(files ^ set(by_ticker))} tickers")
    for t, row in by_ticker.items():
        if t not in files:
            continue
        d = load(data / "a" / f"{t}.json")
        h = d.get("history", {})
        if d.get("date") != str(meta["price_date"]) or abs(d.get("price", 0) - row["p"]) > 1e-6:
            problems.append(f"{t}: detail file is from another build")
        elif len(h.get("d", [])) != len(h.get("c", [])) or len(h.get("d", [])) < 2 or str(h["d"][-1]) != str(meta["price_date"]):
            problems.append(f"{t}: history is broken")
        elif any(c is None or c <= 0 for c in h["c"]):
            problems.append(f"{t}: history has a non-positive price")
        if len(problems) > 40:
            break

    # 5. reference lines
    if not (len(bench.get("d", [])) == len(bench.get("ibov", [])) == len(bench.get("cdi", [])) and len(bench["d"]) >= 252):
        problems.append("bench.json is short or uneven")
    elif str(bench["d"][-1]) != str(meta["price_date"]):
        problems.append("bench.json ends on another session")

    # 6. never replace what is online with something older or much smaller
    if baseline:
        b_meta, b_items = baseline["meta"], baseline["items"]
        if str(meta["price_date"]) < str(b_meta["price_date"]):
            problems.append(f"price date {meta['price_date']} is older than the one online ({b_meta['price_date']})")
        if len(items) < 0.85 * len(b_items):
            problems.append(f"{len(items)} assets against {len(b_items)} online: more than 15% fewer")
        for kind in MIN_COUNT:
            now, was = (sum(1 for i in rows if i["k"] == kind) for rows in (items, b_items))
            if was and now < 0.8 * was:
                problems.append(f"{kind}: {now} against {was} online")
    return problems


def main():
    baseline = None
    if "--baseline" in sys.argv:
        baseline = read_baseline(sys.argv[sys.argv.index("--baseline") + 1])
    problems = check(baseline=baseline)
    if problems:
        print("Data check FAILED:")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    meta = load(DATA / "universe.json")["meta"]
    print(f"Data check passed: session {meta['price_date']}, {meta['counts']}" + (", compared with what is online" if baseline else ""))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
