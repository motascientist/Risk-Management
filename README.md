# Risk Management

Valuation and risk for the stocks, real-estate funds (FIIs) and ETFs listed on B3, the Brazilian exchange,
computed from public data. The interface is in Portuguese.

**Open the app: <https://motascientist.github.io/Risk-Management/>**

<p>
  <img src="docs/img/home.png" width="250" alt="Home: the portfolio, the market of the day and the most traded assets">
  <img src="docs/img/asset.png" width="250" alt="An asset: price chart, fair price by two models and eight criteria">
  <img src="docs/img/portfolio.png" width="250" alt="A portfolio against the Ibovespa and the CDI, allocation and risk">
</p>

## What it shows

- **Price against fair price.** Graham and Bazin, with the formula and every input on screen.
- **Eight objective criteria per stock** (seven for banks): profit in each of five years, return on equity,
  debt, payouts, liquidity.
- **Five years of revenue, profit and payouts**, net debt, the 52-week range and the same figures for the sector.
- **A portfolio, measured.** Return against the CDI and the Ibovespa, the loss to expect on one day in twenty
  (historical VaR), volatility, beta and what moves together. It is stored on the device: no account, no server.
- **Sentences before tables.** Every screen opens with a sentence generated from the data: *"PETR4 negocia 9%
  abaixo do preço justo de Bazin e 57% abaixo do de Graham."* The generators are pure functions and each wording
  is pinned by a test.

The app shows indicators and models with fixed assumptions. It gives no recommendation.

## Data

| Source | What comes from it |
|---|---|
| CVM | company register, annual and quarterly statements, monthly reports of FIIs, fund register |
| B3 | daily quotes (COTAHIST) |
| Banco Central do Brasil | Selic, CDI, IPCA |
| Tesouro Nacional | the Tesouro IPCA+ rate |

All public, none needs a login. [`docs/data-sources.md`](docs/data-sources.md) is the contract as measured: where
each number comes from, the values used to check it and the 32 pitfalls found on the way. Three of them:

- **A split is not a crash.** Sabesp split 1-for-5 in April 2026; six months later the market fell 14.5% in a
  day and twelve stocks lost more than half their price. In the price file both look the same. The exchange
  marks the first and not the second, and the pipeline reads that mark instead of guessing by the size of the
  move.
- **Share counts in thousands.** Vale, Itaú and Taesa report theirs that way and the file has no scale field.
  The company's own earnings per share is the yardstick.
- **"ETF" is not a category in the quote file.** B3 gives one code to every listed fund that is not a FII; a
  third of them were agribusiness, private-equity and credit funds.

## How it is built

- `pipeline/build_data.py`: one Python file, standard library only. Reads the sources and writes the JSON the
  app loads. A build replaces the previous one only when it finishes.
- `pipeline/check_data.py`: the gate before publishing. Refuses a build that is broken, thin or older than what
  is online, so a bad day at a source leaves the site as it was.
- `pipeline/publish.py`: copies `app/` to the `gh-pages` branch, a single commit replaced on each publish. The
  data never enters `main`.
- `app/`: plain HTML, CSS and JavaScript. No framework, no build step, no dependency, no tracking. The charts
  are hand-written SVG.
- `android/`: an 18 KB APK that opens the published app in a WebView. One permission (internet), no code of
  the app inside: see [`android/README.md`](android/README.md).
- `tests/`: the sentences, the risk math and the pipeline's decisions.

## Run it

Python 3.10 or newer; Node only for two of the test files.

```bash
python pipeline/build_data.py        # about two minutes; the first run downloads 430 MB
python -m http.server 8765 -d app    # http://127.0.0.1:8765/
```

```bash
node tests/story.test.js             # 72 sentences
node tests/math.test.js              # 27 risk checks
python tests/test_pipeline.py        # 52 pipeline checks
```

```bash
python pipeline/publish.py --build   # build, check, publish
```

For an unattended run the publisher takes a token from `GITHUB_TOKEN`, or from the variable `RM_TOKEN_VAR`
inside the `.env` file `RM_ENV` points to. It reaches git through the environment, for the push only.

## Limits

- Returns are price-only. Prices are adjusted for splits, bonuses and groupings; dividends are not reinvested.
- End-of-day data, one build per session.
- 41 of the 109 ETFs have net assets and manager; the others show price and risk only.
- Not investment advice.

## Origin

The repository started in 2023 as coursework for a risk-management class: a Python class over Yahoo Finance data,
kept in [`code/`](code/). Two of its formulas are corrected here: volatility is annualized with √252, not with
the square root of the window, and the Sharpe ratio compares annual return with the annual rate.

## License

All rights reserved. The code is public to be read, not reused: see [LICENSE](LICENSE). The data belongs to
its sources.
