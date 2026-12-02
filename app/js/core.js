// Core: formatting, the device-only store (portfolio and preferences) and data loading.
'use strict';

(function () {
  const RM = (window.RM = {});

  RM.$ = (s, el = document) => el.querySelector(s);
  RM.$$ = (s, el = document) => [...el.querySelectorAll(s)];
  RM.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  RM.ok = (v) => v != null && isFinite(v);

  const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const ok = RM.ok;
  RM.fmt = {
    num: (v, d = 2) => (ok(v) ? nf(d).format(v) : '—'),
    brl: (v, d = 2) => (ok(v) ? (v < 0 ? '−R$\u00a0' : 'R$\u00a0') + nf(d).format(Math.abs(v)) : '—'),
    pct: (v, d = 1) => (ok(v) ? nf(d).format(v * 100) + '%' : '—'),
    spct: (v, d = 1) => (ok(v) ? (v > 0 ? '+' : v < 0 ? '−' : '') + nf(d).format(Math.abs(v * 100)) + '%' : '—'),
    sbrl: (v, d = 0) => (ok(v) ? (v > 0 ? '+R$\u00a0' : v < 0 ? '−R$\u00a0' : 'R$\u00a0') + nf(d).format(Math.abs(v)) : '—'),
    big: (v) => {
      if (!ok(v)) return '—';
      const a = Math.abs(v), s = v < 0 ? '−' : '';
      if (a >= 1e9) return `${s}R$\u00a0${nf(1).format(a / 1e9)}\u00a0bi`;
      if (a >= 1e6) return `${s}R$\u00a0${nf(1).format(a / 1e6)}\u00a0mi`;
      if (a >= 1e3) return `${s}R$\u00a0${nf(0).format(a / 1e3)}\u00a0mil`;
      return `${s}R$\u00a0${nf(0).format(a)}`;
    },
    int: (v) => (ok(v) ? nf(0).format(v) : '—'),
    date: (d) => { const s = String(d).replace(/-/g, ''); return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`; },
    monthYear: (d) => { const s = String(d).replace(/-/g, ''); return `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][+s.slice(4, 6) - 1]}/${s.slice(2, 4)}`; },
    dayMonth: (d) => { const s = String(d).replace(/-/g, ''); return `${s.slice(6, 8)}/${s.slice(4, 6)}`; },
  };
  RM.KIND = { acao: 'Ação', fii: 'FII', etf: 'ETF' };
  RM.KINDS = { acao: 'Ações', fii: 'FIIs', etf: 'ETFs' };

  // ------------------------------------------------------------ store (this device only)
  const KEY = 'rm.v2';
  const blank = () => ({ portfolio: [], prefs: { theme: 'auto', welcomed: false } });
  function read() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.portfolio)) return { ...blank(), ...s, prefs: { ...blank().prefs, ...(s.prefs || {}) } };
      const old = JSON.parse(localStorage.getItem('rm.portfolio.v1'));           // first prototype
      if (Array.isArray(old)) return { ...blank(), portfolio: old.map((x) => ({ t: x.t, q: x.q ?? null, pm: null })) };
    } catch { /* unreadable storage: start clean */ }
    return blank();
  }
  let state = read();
  const write = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: lives for the session */ } };
  RM.store = {
    list: () => state.portfolio,
    get: (t) => state.portfolio.find((x) => x.t === t),
    has: (t) => state.portfolio.some((x) => x.t === t),
    add(t) { if (!this.has(t)) { state.portfolio.push({ t, q: null, pm: null }); write(); } },
    remove(t) { const i = state.portfolio.findIndex((x) => x.t === t); if (i < 0) return null; const [gone] = state.portfolio.splice(i, 1); write(); return { entry: gone, index: i }; },
    restore({ entry, index }) { if (!this.has(entry.t)) { state.portfolio.splice(index, 0, entry); write(); } },
    update(t, patch) { const x = this.get(t); if (x) { Object.assign(x, patch); write(); } },
    clear() { state.portfolio = []; write(); },
    prefs: () => state.prefs,
    setPref(k, v) { state.prefs[k] = v; write(); },
  };
  RM.applyTheme = () => {
    const t = state.prefs.theme;
    if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  };

  // ------------------------------------------------------------ data
  let universe = null, bench = null;
  const assets = new Map();
  const json = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
  RM.data = {
    universe() {
      if (!universe) {
        universe = json('data/universe.json').then((u) => {
          u.byT = new Map(u.items.map((i) => [i.t, i]));
          RM.U = u;
          return u;
        });
      }
      return universe;
    },
    asset(t) {
      if (!assets.has(t)) assets.set(t, json(`data/a/${encodeURIComponent(t)}.json`).catch(() => null));
      return assets.get(t);
    },
    bench() {
      if (!bench) {
        bench = json('data/bench.json').then((b) => ({
          ...b, history: { d: b.d, c: b.ibov },
          cdiAt: new Map(b.d.map((d, i) => [d, b.cdi[i]])), ibovAt: new Map(b.d.map((d, i) => [d, b.ibov[i]])),
        }));
      }
      return bench;
    },
    // the user's positions with their data, in the user's order; unknown tickers are dropped
    async positions() {
      const list = RM.store.list();
      const loaded = await Promise.all(list.map((x) => this.asset(x.t)));
      const pairs = list.map((x, i) => [x, loaded[i]]).filter(([, a]) => a);
      return { list: pairs.map(([x]) => x), assets: pairs.map(([, a]) => a) };
    },
  };
})();
