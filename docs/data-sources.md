# Data sources: the contract as measured

Everything here was **downloaded and read**, not copied from documentation. First measured on 2 December 2026,
with PETR4 (stock), MXRF11 (real-estate fund, FII) and BOVA11 (ETF) as test assets. No source needs a login.
Field names are kept as the sources spell them, in Portuguese.

## Map

| Data | Source | Address | Updated |
|---|---|---|---|
| Company register | CVM | `dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/cad_cia_aberta.csv` (1.5 MB) | daily |
| Ticker → company | CVM, FCA | `.../CIA_ABERTA/DOC/FCA/DADOS/fca_cia_aberta_<year>.zip` → `fca_cia_aberta_valor_mobiliario_<year>.csv` (`Codigo_Negociacao`) | weekly |
| Annual statements | CVM, DFP | `.../CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_<year>.zip` (12.9 MB; DRE, BPA, BPP, DFC, DMPL, DVA, `composicao_capital`) | weekly |
| Quarterly statements | CVM, ITR | `.../CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_<year>.zip` (29.6 MB) | weekly |
| FIIs | CVM | `.../FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_<year>.zip` (geral, complemento, ativo_passivo) | weekly |
| ETFs | CVM, Resolution 175 | `.../FI/CAD/DADOS/registro_fundo_classe.zip`: an ETF is `Tipo_Fundo` **FIIM** (351 funds) | daily |
| Quotes | B3, COTAHIST | `bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A<year>.ZIP` (80 to 107 MB a year) | daily, around 23:30 |
| Selic, CDI, IPCA | Banco Central, SGS | `api.bcb.gov.br/dados/serie/bcdata.sgs.<432\|12\|433>/dados?dataInicial=…&dataFinal=…` | daily / monthly |
| Real interest rate | Tesouro Transparente | `PrecoTaxaTesouroDireto.csv` (14.7 MB, full history) | daily |

## Values checked

- **PETR4, 01/12/2026** (COTAHIST, BDI 02): open 42.00, high 42.51, low 41.71, close **41.79**, 58,834 trades,
  R$ 2.21 bn. MXRF11 (BDI 12) closed at 8.80; BOVA11 (BDI 14) at 171.87.
- **Petrobras, DFP 2025** (consolidated, thousands of reais): revenue 497,549,000; profit 110,605,000, of which
  110,129,000 to controlling shareholders (`3.11.01`); equity 417,587,000, with 1,801,000 of minority interests
  (`2.03.09`); 12,888,732,761 shares, none in treasury.
- **Oracle**: earnings per share computed here (110,129,000 thousand ÷ 12,888,732,761) = **8.54** = the EPS the
  company itself declares (`3.99.01.01`).
- **Payouts 2025** (DVA, fixed accounts): interest on equity 30,682,000 (`7.08.04.01`) + dividends 10,554,000
  (`7.08.04.02`) thousand → R$ 3.20 a share.
- **Five fiscal years** (DFP 2021 to 2025), Petrobras profit: R$ 106.7, 188.3, 124.6, 36.6 and 110.1 bn.
- **MXRF11** (report of October 2026): net assets R$ 5.20 bn, 567,206,273 units, NAV per unit 9.1639,
  1,617,116 holders, yield of the month 1.04%, administration fee 0.075% in the month.
- **BOVA11**: index class, net assets R$ 16.98 bn on 30/11/2026, managed by BlackRock.
- **Tesouro IPCA+ 2035** on 01/12/2026: 7.47% a year (buy rate).

## Proof of valuation (PETR4 at R$ 41.79)

With the 2025 annual figures: P/E 4.89, P/B 1.30, dividend yield 7.7%, market value R$ 539 bn.
Graham √(22.5 × 8.54 × 32.26) = R$ 78.75; Bazin 3.20 ÷ 6% = R$ 53.32.

With the twelve months to 30/09/2026, which is what the app shows: profit R$ 140.4 bn, EPS 10.89, equity per
share 39.16, R$ 2.75 a share paid. P/E 3.84, P/B 1.07, Graham R$ 97.97, Bazin R$ 45.82.

## Pitfalls, in the order they were found

1. **Controlling shareholders' equity = `2.03` − `2.03.09`.** `2.03.09` is the MINORITY share; taken for equity it
   gave a P/B of 299 on the first run.
2. **ITR is year-to-date** and carries the same period of the year before. Twelve-month profit = annual (DFP)
   − nine months of last year + nine months of this year.
3. **`ESCALA_MOEDA = MIL` applies to the accounts, not to EPS** (`3.99.*` is already in reais).
4. **Profit for the period includes minorities** (`3.11`); for EPS use `3.11.01`.
5. **CVM CSVs are latin-1, separated by `;`**; the register repeats a company once per market.
6. **Selic target (SGS 432) carries future dates**: the series is filled up to the next Copom meeting.
7. **An ETF is not called ETF at CVM**: it is `FIIM` in `registro_fundo` and "Classes de Cotas de Fundos FIIM" in
   `registro_classe`. Net assets in the fund register can be old (BOVA11: 30/04/2025); the class had it current.
8. **A FII's segment is declared by its administrator** (MXRF11 appears as "Logística").
9. **COTAHIST is fixed-width** (latin-1): ticker 13–24, BDI 11–12 (02 stock, 12 FII, 14 "ETF"), prices in cents
   with no decimal point (open 57–69, high 70–82, low 83–95, last 109–121), volume 171–188, ISIN 231–242,
   distribution number 243–245.
10. **Payouts in the DVA are those DECLARED for the year**, not paid in the last twelve months, and interest on
    equity is gross.
11. **Share count in THOUSANDS for some companies** (Vale 4,268,779; Itaú 11,026,524; Taesa 1,033,497), with no
    scale field in the file. The yardstick is the company's own EPS (`3.99.01.xx`): computed EPS about 1000× the
    declared one means thousands. Without a declared EPS (Santander): market value under 2% of equity means
    thousands.
12. **Controlling profit left at zero with the consolidated total filled** (Klabin, DFP 2025 and ITR 2026): a
    zero next to a non-zero total is "not filled"; the consolidated figure is used.
13. **DVA with interest on equity and dividends at zero** (Vale 2025: everything under "retained earnings").
    The main source of payouts is the cash flow (`6.03.xx`, free text: "dividendos", "capital próprio"), paid in
    twelve months; the DVA is the fallback.
14. **Payments to partners of subsidiaries** sit in the cash flow under another name ("Pagamento dividendos SCPs
    e SPEs", Klabin): left out, together with "não controladores".
15. **A unit's composition carries tickers**: "1 KLBN3 + 4 KLBN4". Adding every number gives 12; the tickers are
    removed first.
16. **Banco Central: `ultimos/N` takes at most 20 values** (HTTP 400 above that); for twelve months, use
    `dataInicial`/`dataFinal`.
17. **Vale, fourth quarter of 2025**: R$ 34.9 bn of profit to September and R$ 13.8 bn in the year. The P/E of
    106 on the twelve months to 30/09/2026 is real data, not an error.
18. **Data with no yardstick that closes** (GFSA3, CBAV3): the app hides the valuation and says so, instead of
    showing a wrong number.
19. **BDI 14 is not "ETF"**: B3 gives the same code to every listed fund unit that is not a FII. Of 167 liquid
    tickers, 58 were Fiagros, FIPs, FIDCs, infrastructure funds and even two FIIs. Rule adopted, on positive
    evidence only: an item is an ETF when it has an index-fund class (FIIM) at CVM or the name of an ETF manager,
    and never when its own name declares another kind. 109 remain. A true ETF may have been left out.
20. **B3's short name matches several funds at CVM** ("ISHARES BOVA" fits four). A link is made only when the
    match is unique; the five most traded ambiguous ones (BOVA11, BOVV11, DIVO11, GOLD11, BITH11) are tied by
    hand in `ETF_BY_HAND`. 41 of the 109 ETFs have net assets and manager; the others show price and risk only.
21. **B3's instrument register was NOT measured.** The daily file with the official category of each ticker would
    settle items 19 and 20, but its download address asks for a captcha token. It was not worked around.
22. **A newly listed asset** (fewer than 21 sessions) fits no standard period; the screen offers "Tudo". Risk and
    comparisons appear from 60 sessions on.
23. **Revenue, profit and payouts of five years** are company totals, not per share: splits and groupings would
    distort a per-share series.
24. **Net debt** = `2.01.04` + `2.02.01` (loans and financing) − `1.01.01` − `1.01.02` (cash and short-term
    investments). Banks and insurers use another chart of accounts: no debt block, and 7 criteria instead of 8.

### A split is not a crash (found while preparing the first publish)

The first version treated any daily move above 50% as a split and dropped it. The two-year history had 42 such
moves in 36 assets, and they were two different things:

25. **Splits, bonuses and groupings are marked in COTAHIST itself.** On the ex-date the security's distribution
    number (`DISMES`, 243–245) changes and the specification field (`ESPECI`, 40–49) carries an ex-mark:
    `ON      NM` → `ON  EB  NM`. Sabesp, 28 → 29/04/2026: close 167.00 → 32.99, `DISMES` 167 → 168, mark `EB`,
    traded value unchanged (R$ 410 mn → R$ 315 mn): a 1-for-5 split. Unadjusted, the app showed "−79% in 12
    months" for a stock that rose 11%.
26. **A crash carries neither.** On 26/10/2026 BOVA11 fell 14.5% (201.69 → 172.42, on 2.5 times the traded value
    of the day before) and twelve stocks in the app fell more than 50% (Magazine Luiza −58%), with the same
    `DISMES` and no mark. Those are real losses. Dropped as "splits", they made those twelve stocks look less
    risky than they are.
27. **The marks**: `ED` dividend, `EJ` interest on equity, `ER` income (FIIs), `EA` amortization, `ES`
    subscription, `EB` bonus or split, `EG` grouping, `EC` spin-off, and combinations (`EDJ`, `ERB`, `EDB`). `EX`
    stands for more marks than the three letters hold. `ATZ` is an update, not an ex-mark. In three years:
    14,881 changes of distribution number, 10,824 of them `ER`.
28. **Marks stay for about ten sessions and pile up.** TEPP11: `EB` on 28/11/2025 (a 1-for-10 split), then
    `ERB` on 01/12 when the monthly income went ex. The `B` is the split still on screen, not a second one: only
    the letters that were not there the day before are that day's event.
29. **The factor is not in the file.** It is measured: opening price on the ex-date over the previous close,
    rounded to the nearest usual ratio (1:2 … 1000:1) when within 8% of one. Sabesp: 33.40 ÷ 167.00 = 0.2000.
    Penny-stock groupings are the weak case (a previous close of R$ 0.04 is a 12% grid). Only share events are
    adjusted (`B`, `G`, `C`, `X`); cash is not (`D`, `J`, `R`, `A`): returns are price-only. When cash goes ex
    on the same day as a bonus, the gap includes it: a few percent, in the asset's favour. After adjustment, 14
    moves above 50% remain in the two-year history: the twelve of 26/10/2026 and two in penny stocks.

### Windows count market sessions

30. **"The last 252" of a thinly traded asset is not twelve months.** Its last 252 trades can span two years.
    Every window is counted on the market's calendar (every date in the files): liquidity is the value traded in
    the last 21 sessions ÷ 21, not the average of the asset's last 21 trading days; the 12-month return starts
    from the close 252 sessions back (the nearest earlier trade within five sessions counts; none, no figure).
    Three FIIs that traded on 5 to 18 of the last 21 sessions left the app with this rule.

### Fiscal years that do not end in December

31. **São Martinho, Jalles Machado (March), Camil (February), BrasilAgro (June).** Their annual report sits in
    the DFP file of the year in which the fiscal year ENDS, and their year-to-date periods start on the day after
    it, not on 1 January. Twelve-month profit = annual − same period a year before + period in course, with the
    period chosen by its start date. Reading only "last calendar year" left these four up to 21 months behind.

### The turn of the year

32. **In January "this year's" files are empty.** COTAHIST of the new year has a few sessions; December's FII
    report arrives in mid-January; annual statements come out between February and March and quarterly ones in
    May. The pipeline therefore reads three years of quotes and of FII reports, seven of annual statements (five
    full years remain on any day) and the quarterly forms of this year and the last. With two years, every
    January the price history would shrink to one year, the 12-month return and the FIIs' yield would vanish
    for weeks, and twelve-month profit would fall back to the previous annual report.

## Limits

- Returns are price-only: dividends, interest on equity, FII income and amortizations are not reinvested.
- Subscription rights are not adjusted.
- End-of-day data: one build per session, from the file B3 publishes at night.
- An ETF's holdings and index are not in these sources; 68 of 109 ETFs have price and risk only.

## Licensing of the data (not measured)

- Commercial redistribution of B3 quotes has its own market-data licence.
- Yahoo Finance, used by the 2023 code in `code/`, does not allow commercial use of its data.
- Publishing a buy or sell recommendation is an analyst's activity (CVM Resolution 20). The app shows
  indicators and models with their assumptions visible, and no recommendation.
