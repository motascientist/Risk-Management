// Risk math. Portfolio version of the 2023 Risk Management class project, with its two formulas fixed:
// volatility is annualized with sqrt(252), and Sharpe compares annual return with the annual CDI.
// Pure functions: tested in tests/math.test.js.
'use strict';

(function (root) {
  const YEAR = 252;

  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  function std(x) { const m = mean(x); return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1)); }
  function corr(a, b) {
    const ma = mean(a), mb = mean(b);
    let sab = 0, sa = 0, sb = 0;
    for (let i = 0; i < a.length; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; sa += x * x; sb += y * y; }
    return sa && sb ? sab / Math.sqrt(sa * sb) : null;
  }

  // date -> daily return, for the last `sessions` trading days of an asset's history. Prices arrive adjusted for
  // splits and groupings (the pipeline reads them from the exchange file), so every move left is a real one:
  // a 58% fall in one day stays in the risk of whoever held the stock.
  function returnsByDate(history, sessions = YEAR) {
    const { d, c } = history;
    const out = new Map();
    for (let i = Math.max(1, d.length - sessions); i < d.length; i++) {
      out.set(d[i], c[i] / c[i - 1] - 1);
    }
    return out;
  }

  function seriesRisk(r, cdi, bench) {
    const vol = std(r) * Math.sqrt(YEAR);
    const ret = r.reduce((g, v) => g * (1 + v), 1) - 1;          // return over the whole window
    const ann = (1 + ret) ** (YEAR / r.length) - 1;
    let peak = 1, g = 1, mdd = 0;
    for (const v of r) { g *= 1 + v; peak = Math.max(peak, g); mdd = Math.min(mdd, g / peak - 1); }
    const var95 = [...r].sort((x, y) => x - y)[Math.floor(0.05 * r.length)];
    let beta = null;
    if (bench) {
      const mb = mean(bench), mr = mean(r);
      let cov = 0, vb = 0;
      for (let i = 0; i < r.length; i++) { cov += (r[i] - mr) * (bench[i] - mb); vb += (bench[i] - mb) ** 2; }
      beta = vb ? cov / vb : null;
    }
    return { vol, ret, ann, mdd, var95, beta, sharpe: vol ? (ann - cdi) / vol : null };
  }

  // Weights by value when every position has a quantity; equal weights otherwise
  function weightsOf(list, prices) {
    const allQty = list.length > 0 && list.every((x) => x.q > 0);
    const values = list.map((x, i) => (allQty ? x.q * prices[i] : 1));
    const total = values.reduce((s, v) => s + v, 0);
    const allCost = allQty && list.every((x) => x.pm > 0);
    return { w: values.map((v) => v / total), values: allQty ? values : null, total: allQty ? total : null,
      cost: allCost ? list.reduce((s, x) => s + x.q * x.pm, 0) : null };
  }

  // The portfolio as one series: today's weights applied to every day of the common history
  function portfolio(list, assets, benchHistory, cdi) {
    const prices = assets.map((a) => a.price);
    const W = weightsOf(list, prices);
    const maps = assets.map((a) => returnsByDate(a.history));
    const bmap = benchHistory ? returnsByDate(benchHistory) : null;
    let dates = [...maps[0].keys()].filter((d) => maps.every((m) => m.has(d)));
    if (bmap) dates = dates.filter((d) => bmap.has(d));
    if (dates.length < 60) return { ...W, enough: false };
    const R = maps.map((m) => dates.map((d) => m.get(d)));
    const rp = dates.map((_, t) => R.reduce((s, ri, i) => s + W.w[i] * ri[t], 0));
    const risk = seriesRisk(rp, cdi, bmap ? dates.map((d) => bmap.get(d)) : null);
    const weightedVol = R.reduce((s, ri, i) => s + std(ri) * Math.sqrt(YEAR) * W.w[i], 0);
    return { ...W, ...risk, enough: true, dates, rp, weightedVol, C: R.map((a) => R.map((b) => corr(a, b))) };
  }

  // Cumulative change (0 = start) of a return series, one point per date, starting with a zero
  function cumulative(returns) {
    const out = [0];
    let g = 1;
    for (const r of returns) { g *= 1 + r; out.push(g - 1); }
    return out;
  }

  // Change of a level series (prices or an index) against its first point
  const change = (levels) => levels.map((v) => v / levels[0] - 1);

  function median(values) {
    const s = values.filter((v) => v != null && isFinite(v)).sort((a, b) => a - b);
    if (!s.length) return null;
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  }

  const api = { YEAR, mean, std, corr, returnsByDate, seriesRisk, weightsOf, portfolio, cumulative, change, median };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
