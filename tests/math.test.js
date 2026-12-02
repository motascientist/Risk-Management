// Run: node tests/math.test.js
// The risk math against values worked out by hand, including the two formulas the 2023 class code got wrong.
'use strict';
const assert = require('node:assert/strict');
const M = require('../app/js/math.js');

let passed = 0;
const near = (name, got, want, tol = 1e-9) => { assert.ok(Math.abs(got - want) <= tol, `${name}: got ${got}, want ${want}`); passed++; };
const same = (name, got, want) => { assert.deepEqual(got, want, name); passed++; };

// basics
near('mean', M.mean([1, 2, 3, 6]), 3);
near('sample std', M.std([2, 4, 4, 4, 5, 5, 7, 9]), Math.sqrt(32 / 7));
near('perfect correlation', M.corr([1, 2, 3], [2, 4, 6]), 1);
near('inverse correlation', M.corr([1, 2, 3], [3, 2, 1]), -1);
same('median even', M.median([4, null, 1, 3, 2]), 2.5);

// returns: prices arrive split-adjusted, so a 50% fall in one day is a real loss and stays in the series
const hist = { d: [1, 2, 3, 4, 5], c: [100, 110, 55, 60.5, 30.25] };
const r = M.returnsByDate(hist);
same('every session kept', [...r.keys()], [2, 3, 4, 5]);
near('daily return', r.get(2), 0.10);
near('a crash is a return', r.get(3), -0.50);
same('window counts sessions', [...M.returnsByDate(hist, 2).keys()], [4, 5]);

// annualized volatility uses sqrt(252), not sqrt(window)
const daily = [0.01, -0.01, 0.02, -0.02, 0.01, -0.01, 0.02, -0.02];
const risk = M.seriesRisk(daily, 0.1, daily);
near('volatility', risk.vol, M.std(daily) * Math.sqrt(252));
near('beta against itself', risk.beta, 1);
// Sharpe compares annual return with the annual rate
near('sharpe', risk.sharpe, (risk.ann - 0.1) / risk.vol);
near('window return', risk.ret, daily.reduce((g, v) => g * (1 + v), 1) - 1);
// worst peak-to-trough fall of the compounded series
near('max drawdown', M.seriesRisk([0.10, -0.20, 0.05, -0.10], 0, null).mdd, 1.1 * 0.8 * 1.05 * 0.9 / 1.1 - 1);
// historical VaR: the 5th percentile of the observed days
const hundred = Array.from({ length: 100 }, (_, i) => (i - 50) / 1000);
near('var95', M.seriesRisk(hundred, 0, null).var95, -0.045);

// weights: by value when every position has a quantity, equal otherwise
const byValue = M.weightsOf([{ q: 10 }, { q: 30 }], [10, 10]);
same('weights by value', byValue.w, [0.25, 0.75]);
near('total', byValue.total, 400);
same('equal weights', M.weightsOf([{ q: 10 }, { q: null }], [10, 10]).w, [0.5, 0.5]);
same('no total without quantities', M.weightsOf([{ q: 10 }, { q: null }], [10, 10]).total, null);
near('cost needs every average price', M.weightsOf([{ q: 10, pm: 8 }, { q: 30, pm: 9 }], [10, 10]).cost, 350);
same('cost missing', M.weightsOf([{ q: 10, pm: 8 }, { q: 30 }], [10, 10]).cost, null);

// portfolio: two assets that mirror each other cancel out
const dates = Array.from({ length: 80 }, (_, i) => i + 1);
const up = dates.map((_, i) => 100 * (1 + (i % 2 ? 0.01 : -0.01) * (i % 3)));
const a = { price: 10, history: { d: dates, c: dates.map((_, i) => 100 + Math.sin(i) * 5) } };
const b = { price: 10, history: { d: dates, c: dates.map((_, i) => 100 + Math.sin(i) * 5) } };
const pf = M.portfolio([{ q: 1 }, { q: 1 }], [a, b], { d: dates, c: up }, 0.1);
near('identical assets correlate at 1', pf.C[0][1], 1);
near('no diversification between twins', pf.vol, pf.weightedVol, 1e-9);
same('enough history', pf.enough, true);
same('short history is refused', M.portfolio([{ q: 1 }], [{ price: 1, history: { d: [1, 2, 3], c: [1, 2, 3] } }], null, 0).enough, false);

// cumulative change starts at zero
same('cumulative', M.cumulative([0.1, -0.5]).map((v) => +v.toFixed(4)), [0, 0.1, -0.45]);
same('change', M.change([50, 55, 45]).map((v) => +v.toFixed(2)), [0, 0.1, -0.1]);

console.log(`${passed} checks ok`);
