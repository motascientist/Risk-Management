// Charts, drawn in plain SVG. One job per chart: a line for change over time, bars for magnitude,
// a ruler for price against reference values, a ring for parts of a whole. Marks are thin, data ends are
// rounded, grids recede, and every chart answers a pointer (crosshair or per-mark tooltip).
'use strict';

(function () {
  const { RM } = window;
  const { esc, fmt, ok, $ } = RM;
  const charts = (RM.charts = {});
  const INSET = 16;                     // charts bleed to the screen edge on phones; text keeps this margin

  function tipFor(el) {
    let tip = $('.tip', el);
    if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; el.append(tip); }
    return tip;
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function placeTip(tip, svg, px, py, W, H) {
    const rect = svg.getBoundingClientRect();
    tip.hidden = false;
    const half = tip.offsetWidth / 2 + 6;
    tip.style.left = clamp((px / W) * rect.width, half, rect.width - half) + 'px';
    tip.style.top = Math.max((py / H) * rect.height, tip.offsetHeight + 12) + 'px';
  }
  // Pointer scrubbing shared by the line charts: mouse hovers, a finger drags sideways
  function scrub(svg, toIndex, show, hide) {
    const move = (ev) => show(toIndex(ev));
    svg.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse' || ev.buttons || ev.pressure > 0) move(ev); });
    svg.addEventListener('pointerdown', move);
    ['pointerleave', 'pointerup', 'pointercancel'].forEach((t) => svg.addEventListener(t, (ev) => { if (t !== 'pointerup' || ev.pointerType !== 'mouse') hide(); }));
  }

  // ------------------------------------------------------------ price: one series, edge to edge
  charts.price = (el, { dates, closes, onScrub, onLeave }) => {
    const W = el.clientWidth || 360, H = W > 560 ? 270 : 214, T = 26, B = 26;
    const n = closes.length;
    const lo = Math.min(...closes), hi = Math.max(...closes);
    const pad = (hi - lo) * 0.14 || hi * 0.05;
    const y0 = lo - pad, y1 = hi + pad;
    const RP = 12;                                             // room for the last point's dot
    const x = (i) => (n > 1 ? i / (n - 1) : 0.5) * (W - RP);
    const y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const line = closes.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const iMax = closes.indexOf(hi), iMin = closes.lastIndexOf(lo);
    const lx = (i) => clamp(x(i), INSET + 28, W - INSET - 28);
    const label = n > 70 ? fmt.monthYear : fmt.dayMonth;
    const ticks = [0, 1 / 3, 2 / 3, 1].map((f) => Math.round(f * (n - 1)));
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Preço de fechamento de ${fmt.date(dates[0])} a ${fmt.date(dates[n - 1])}">
      <line class="grid" x1="0" x2="${W}" y1="${y(y0 + (y1 - y0) / 3)}" y2="${y(y0 + (y1 - y0) / 3)}"/>
      <line class="grid" x1="0" x2="${W}" y1="${y(y0 + (2 * (y1 - y0)) / 3)}" y2="${y(y0 + (2 * (y1 - y0)) / 3)}"/>
      <path class="area" d="${line}L${x(n - 1).toFixed(1)},${H - B}L0,${H - B}Z"/><path class="line" d="${line}"/>
      <text class="ext" x="${lx(iMax)}" y="${y(hi) - 9}" text-anchor="middle">${fmt.brl(hi)}</text>
      ${hi > lo ? `<text class="ext" x="${lx(iMin)}" y="${y(lo) + 17}" text-anchor="middle">${fmt.brl(lo)}</text>` : ''}
      ${ticks.map((i, k) => `<text x="${k === 0 ? INSET : k === 3 ? W - INSET : x(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 3 ? 'end' : 'middle'}">${label(dates[i])}</text>`).join('')}
      <circle class="dot" cx="${x(n - 1)}" cy="${y(closes[n - 1])}" r="4.5"/>
      <line class="cross" y1="${T - 10}" y2="${H - B}" visibility="hidden"/><circle class="dot" data-scrub r="5.5" visibility="hidden"/>
      <rect width="${W}" height="${H}" fill="transparent"/></svg>`;
    const svg = $('svg', el), cross = $('.cross', el), dot = $('[data-scrub]', el);
    scrub(svg, (ev) => {
      const rect = svg.getBoundingClientRect();
      return clamp(Math.round((((ev.clientX - rect.left) / rect.width) * W / (W - RP)) * (n - 1)), 0, n - 1);
    }, (i) => {
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(closes[i])); dot.setAttribute('visibility', 'visible');
      if (onScrub) onScrub(i);
    }, () => {
      cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden');
      if (onLeave) onLeave();
    });
  };

  // A bare shape for summary cards: no axis, no pointer
  charts.mini = (el, values) => {
    const W = el.clientWidth || 320, H = 72, n = values.length;
    const lo = Math.min(...values), hi = Math.max(...values), span = hi - lo || 1;
    const x = (i) => (i / (n - 1)) * W, y = (v) => 6 + (1 - (v - lo) / span) * (H - 12);
    const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" aria-hidden="true"><path class="area" d="${line}L${W},${H}L0,${H}Z"/><path class="line" d="${line}"/></svg>`;
  };

  // ------------------------------------------------------------ comparison: change since the start, in %
  // series: [{ name, cls: '' | 's2' | 'ref', values }]. The first series is the subject; 'ref' is a reference line.
  charts.compare = (el, { dates, series }) => {
    const W = el.clientWidth || 360, H = W > 560 ? 270 : 224, T = 14, B = 26;
    const n = dates.length;
    const all = series.flatMap((s) => s.values);
    const lo = Math.min(0, ...all), hi = Math.max(0, ...all);
    const pad = (hi - lo) * 0.1 || 0.01;
    const y0 = lo - pad, y1 = hi + pad;
    const x = (i) => (i / (n - 1)) * (W - 12), y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const path = (vals) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const step = niceStep((y1 - y0) / 3);
    const grid = [];
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) grid.push(+v.toFixed(6));
    const label = n > 70 ? fmt.monthYear : fmt.dayMonth;
    const ticks = [0, 1 / 3, 2 / 3, 1].map((f) => Math.round(f * (n - 1)));
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(series.map((s) => `${s.name} ${fmt.spct(s.values[n - 1])}`).join(', '))}">
      ${grid.map((v) => `<line class="${Math.abs(v) < 1e-9 ? 'cross' : 'grid'}" x1="0" x2="${W}" y1="${y(v)}" y2="${y(v)}"/>${Math.abs(v) < 1e-9 ? '' : `<text x="${INSET}" y="${y(v) - 5}">${fmt.spct(v, 0)}</text>`}`).join('')}
      ${[...series].reverse().map((s) => `<path class="line ${s.cls}" d="${path(s.values)}"/>`).join('')}
      ${series.map((s) => `<circle class="dot ${s.cls}" cx="${x(n - 1)}" cy="${y(s.values[n - 1])}" r="4"/>`).join('')}
      ${ticks.map((i, k) => `<text x="${k === 0 ? INSET : k === 3 ? W - INSET : x(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 3 ? 'end' : 'middle'}">${label(dates[i])}</text>`).join('')}
      <line class="cross" y1="${T}" y2="${H - B}" visibility="hidden" data-x/>
      ${series.map((s) => `<circle class="dot ${s.cls}" data-pt r="5" visibility="hidden"/>`).join('')}
      <rect width="${W}" height="${H}" fill="transparent"/></svg>`;
    const svg = $('svg', el), cross = $('[data-x]', el), pts = RM.$$('[data-pt]', el), tip = tipFor(el);
    const color = { '': 'var(--c1)', s2: 'var(--c2)', ref: 'var(--ref)' };
    scrub(svg, (ev) => {
      const rect = svg.getBoundingClientRect();
      return clamp(Math.round((((ev.clientX - rect.left) / rect.width) * W / (W - 12)) * (n - 1)), 0, n - 1);
    }, (i) => {
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
      pts.forEach((p, k) => { p.setAttribute('cx', x(i)); p.setAttribute('cy', y(series[k].values[i])); p.setAttribute('visibility', 'visible'); });
      tip.innerHTML = `${fmt.date(dates[i])}<br>${series.map((s) => `<i style="background:${color[s.cls]}"></i>${esc(s.name)} <b>${fmt.spct(s.values[i])}</b>`).join('<br>')}`;
      placeTip(tip, svg, x(i), T + 4, W, H);
    }, () => {
      tip.hidden = true; cross.setAttribute('visibility', 'hidden'); pts.forEach((p) => p.setAttribute('visibility', 'hidden'));
    });
  };
  function niceStep(raw) {
    const mag = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
  }

  // ------------------------------------------------------------ ruler: price against reference values
  // marks: [{ label, v, cls: 'price' | 'a' | 'b' }]. Every mark is named and valued on the chart.
  charts.ruler = (el, marks) => {
    const W = el.clientWidth || 320, P = 44, Y = 52;
    const vals = marks.map((m) => m.v);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || hi * 0.1 || 1;
    const x = (v) => P + ((v - lo) / span) * (W - 2 * P);
    const sorted = marks.map((m) => ({ ...m, x: x(m.v) })).sort((a, b) => a.x - b.x);
    let last = -1e9, up = false;
    sorted.forEach((m) => { m.up = m.x - last < 92 ? !up : true; up = m.up; last = m.x; });
    const H = sorted.some((m) => !m.up) ? 104 : 72;
    const tx = (m) => { const half = Math.max(m.label.length, 9) * 3.7; return clamp(m.x, half + 2, W - half - 2); };
    el.innerHTML = `<svg class="ruler" viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(marks.map((m) => `${m.label} ${fmt.brl(m.v)}`).join(', '))}">
      <line class="track" x1="${P - 26}" x2="${W - P + 26}" y1="${Y}" y2="${Y}"/>
      ${sorted.map((m) => `<g><title>${esc(m.label)}: ${fmt.brl(m.v)}</title>
        <circle class="m-${m.cls}" cx="${m.x}" cy="${Y}" r="${m.cls === 'price' ? 9 : 7.5}"/>
        <text class="lbl" x="${tx(m)}" y="${m.up ? Y - 31 : Y + 30}" text-anchor="middle">${esc(m.label)}</text>
        <text class="lbl2" x="${tx(m)}" y="${m.up ? Y - 17 : Y + 44}" text-anchor="middle">${fmt.brl(m.v)}</text></g>`).join('')}</svg>`;
  };

  // ------------------------------------------------------------ histogram of daily returns
  // The worst 5% of the days are a second series, named on the chart and in the key below it.
  charts.histogram = (el, rets, var95) => {
    const W = el.clientWidth || 320, H = 168, T = 24, B = 24, N = W > 520 ? 33 : 25;
    const sorted = [...rets].sort((a, b) => a - b);
    const range = Math.max(Math.abs(sorted[Math.floor(0.01 * sorted.length)]), Math.abs(sorted[Math.floor(0.99 * sorted.length)])) * 1.25 || 0.01;
    const bw = (2 * range) / N;
    const bins = Array.from({ length: N }, () => 0);
    rets.forEach((r) => { bins[clamp(Math.floor((r + range) / bw), 0, N - 1)]++; });
    const top = Math.max(...bins), w = W / N;
    const x = (v) => ((v + range) / (2 * range)) * W, h = (c) => (c / top) * (H - T - B);
    const tx = clamp(x(var95), 4, W - 4);
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="Distribuição das variações diárias; em 5% dos pregões a queda passou de ${fmt.pct(-var95)}">
      ${bins.map((c, i) => { const lo = -range + i * bw; return c ? `<rect class="bar ${lo + bw / 2 < var95 ? 'tail' : ''}" x="${(i * w + 1).toFixed(1)}" y="${(H - B - Math.max(h(c), 2)).toFixed(1)}" width="${Math.max(w - 2, 1).toFixed(1)}" height="${Math.max(h(c), 2).toFixed(1)}" rx="2.5" data-lo="${lo}" data-c="${c}"/>` : ''; }).join('')}
      <line class="base" x1="0" x2="${W}" y1="${H - B}" y2="${H - B}"/>
      <line class="cross" x1="${tx}" x2="${tx}" y1="${T - 6}" y2="${H - B}" stroke-dasharray="3 3"/>
      <text class="mark-lbl" x="${clamp(tx + 6, 6, W - 110)}" y="${T - 10}">${fmt.spct(var95, 1)}</text>
      ${[-range, 0, range].map((v, k) => `<text x="${k === 0 ? 2 : k === 2 ? W - 2 : x(v)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${fmt.spct(v, 1)}</text>`).join('')}</svg>`;
    const svg = $('svg', el), tip = tipFor(el);
    const show = (ev) => {
      const b = ev.target.closest('.bar');
      if (!b) { tip.hidden = true; return; }
      const lo = +b.dataset.lo;
      tip.innerHTML = `${fmt.spct(lo, 1)} a ${fmt.spct(lo + bw, 1)} · <b>${b.dataset.c} ${b.dataset.c === '1' ? 'pregão' : 'pregões'}</b>`;
      placeTip(tip, svg, +b.getAttribute('x') + w / 2, +b.getAttribute('y'), W, H);
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  };

  // ------------------------------------------------------------ bars by period
  // series: [{ name, cls: '' | 's2', values }]. Bars grow from the zero line; tapping a period shows its values.
  charts.bars = (el, { labels, series, format = fmt.big, highlightLast = true }) => {
    const W = el.clientWidth || 320, H = 196, T = 22, B = 24, G = labels.length, S = series.length;
    const all = series.flatMap((s) => s.values.filter(ok));
    const hi = Math.max(0, ...all), lo = Math.min(0, ...all), span = hi - lo || 1;
    const y = (v) => T + (1 - (v - lo) / span) * (H - T - B);
    const gw = W / G, bw = clamp((gw - 10) / S - 2, 5, 34);
    const bx = (g, s) => g * gw + (gw - S * bw - (S - 1) * 2) / 2 + s * (bw + 2);
    const bar = (v, g, s, cls) => {
      if (!ok(v)) return '';
      const top = Math.min(y(v), y(0)), hgt = Math.max(Math.abs(y(v) - y(0)), 2);
      return `<rect class="bar ${cls} ${v < 0 ? 'neg' : ''}" x="${bx(g, s).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${hgt.toFixed(1)}" rx="${Math.min(4, bw / 2)}"/>`;
    };
    const lastLabels = highlightLast ? series.map((s, k) => {
      const v = s.values[G - 1];
      if (!ok(v) || S > 1) return '';
      return `<text class="val-lbl" x="${bx(G - 1, k) + bw / 2}" y="${(v >= 0 ? y(v) - 6 : y(v) + 14).toFixed(1)}" text-anchor="middle">${format(v)}</text>`;
    }).join('') : '';
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${esc(series.map((s) => `${s.name}: ${labels.map((l, i) => `${l} ${ok(s.values[i]) ? format(s.values[i]) : 'sem dado'}`).join(', ')}`).join('. '))}">
      ${labels.map((l, g) => series.map((s, k) => bar(s.values[g], g, k, s.cls)).join('')).join('')}
      <line class="base" x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}"/>${lastLabels}
      ${labels.map((l, g) => `<text x="${g * gw + gw / 2}" y="${H - 6}" text-anchor="middle">${esc(l)}</text>`).join('')}
      ${labels.map((l, g) => `<rect data-g="${g}" x="${g * gw}" y="0" width="${gw}" height="${H}" fill="transparent"/>`).join('')}</svg>`;
    const svg = $('svg', el), tip = tipFor(el);
    const color = { '': 'var(--c1)', s2: 'var(--c2)' };
    const show = (ev) => {
      const hit = ev.target.closest('[data-g]');
      if (!hit) { tip.hidden = true; return; }
      const g = +hit.dataset.g;
      tip.innerHTML = `${esc(labels[g])}<br>${series.map((s) => `<i style="background:${color[s.cls]}"></i>${esc(s.name)} <b>${ok(s.values[g]) ? format(s.values[g]) : '—'}</b>`).join('<br>')}`;
      placeTip(tip, svg, g * gw + gw / 2, Math.min(...series.map((s) => (ok(s.values[g]) ? y(Math.max(s.values[g], 0)) : H))), W, H);
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  };

  // ------------------------------------------------------------ ring: parts of a whole
  // slices: [{ name, v (0..1), color }]. Segments are separated by a surface gap; the center names the hovered one.
  charts.donut = (el, slices, center) => {
    const R = 62, C = 2 * Math.PI * R, GAP = slices.length > 1 ? 3 : 0;
    let acc = 0;
    const arcs = slices.map((s, i) => {
      const len = s.v * C, dash = Math.max(len - GAP, 1);
      const out = `<circle class="seg-arc" data-i="${i}" cx="74" cy="74" r="${R}" stroke="${s.color}" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${(-acc).toFixed(2)}"/>`;
      acc += len;
      return out;
    }).join('');
    el.innerHTML = `<div class="donut"><svg viewBox="0 0 148 148" width="148" height="148" role="img" aria-label="${esc(slices.map((s) => `${s.name} ${fmt.pct(s.v, 0)}`).join(', '))}">
      <g transform="rotate(-90 74 74)">${arcs}</g></svg><div class="center"><b>${esc(center.top)}</b><span>${esc(center.bottom)}</span></div></div>`;
    const top = $('.center b', el), bottom = $('.center span', el), svg = $('svg', el);
    const reset = () => { top.textContent = center.top; bottom.textContent = center.bottom; RM.$$('.seg-arc', el).forEach((a) => { a.style.opacity = ''; }); };
    const focus = (ev) => {
      const arc = ev.target.closest('.seg-arc');
      if (!arc) { reset(); return; }
      const s = slices[+arc.dataset.i];
      top.textContent = fmt.pct(s.v, 0); bottom.textContent = s.name;
      RM.$$('.seg-arc', el).forEach((a) => { a.style.opacity = a === arc ? '' : '0.35'; });
    };
    svg.addEventListener('pointermove', focus);
    svg.addEventListener('pointerdown', focus);
    svg.addEventListener('pointerleave', reset);
  };

  // ------------------------------------------------------------ small HTML charts
  // Horizontal bars: the subject in the series color, references in neutral gray, value written on every bar
  charts.hbars = (rows) => {
    const top = Math.max(...rows.map((r) => r.v), 0.0001);
    return `<div class="hbars">${rows.map((r) => `<div class="hbar ${r.main ? 'main' : ''}"><span class="lab">${esc(r.label)}</span><span class="val">${esc(r.text)}</span>
      <div class="track"><div class="fill" style="width:${clamp((r.v / top) * 100, 0, 100).toFixed(1)}%"></div></div></div>`).join('')}</div>`;
  };

  charts.breadth = (down, flat, up) => {
    const total = down + flat + up || 1;
    const seg = (cls, k) => (k ? `<i class="${cls}" style="flex:${k / total}"></i>` : '');
    return `<div class="breadth" role="img" aria-label="${down} em queda, ${flat} estáveis, ${up} em alta">${seg('d', down)}${seg('f', flat)}${seg('u', up)}</div>
      <div class="breadth-key"><span><b>${down}</b> em queda</span>${flat ? `<span><b>${flat}</b> ${flat === 1 ? 'estável' : 'estáveis'}</span>` : ''}<span><b>${up}</b> em alta</span></div>`;
  };

  charts.range52 = (lo, hi, cur) => {
    const pos = hi > lo ? clamp(((cur - lo) / (hi - lo)) * 100, 0, 100) : 50;
    return `<div class="range52"><div class="track" role="img" aria-label="Cotação de ${fmt.brl(cur)} entre a mínima de ${fmt.brl(lo)} e a máxima de ${fmt.brl(hi)} em 52 semanas"><span class="knob" style="left:${pos.toFixed(1)}%"></span></div>
      <div class="ends"><span>Mínima <b>${fmt.brl(lo)}</b></span><span>Máxima <b>${fmt.brl(hi)}</b></span></div></div>`;
  };

  function divColor(v) {
    const s = getComputedStyle(document.documentElement);
    const pole = (v >= 0 ? s.getPropertyValue('--div-pos') : s.getPropertyValue('--div-neg')).trim();
    const k = Math.min(1, Math.abs(v));
    return { bg: k < 0.05 ? s.getPropertyValue('--div-mid').trim() : `rgba(${pole}, ${(0.14 + 0.86 * k).toFixed(2)})`, ink: k > 0.55 ? '#ffffff' : 'var(--ink)' };
  }
  charts.heatmap = (tickers, C) => {
    const rows = tickers.map((t, i) => `<tr><th scope="row">${esc(t)}</th>${C[i].map((v, j) => {
      const c = divColor(v ?? 0);
      return `<td style="background:${c.bg};color:${c.ink}" title="${esc(t)} × ${esc(tickers[j])}: ${fmt.num(v)}">${i === j ? '1' : fmt.num(v)}</td>`;
    }).join('')}</tr>`).join('');
    return `<div class="scroll-x"><table class="heat"><tr><th></th>${tickers.map((t) => `<th scope="col">${esc(t)}</th>`).join('')}</tr>${rows}</table></div>
      <div class="heat-key"><span>−1</span><span class="steps">${[-1, -0.5, 0, 0.5, 1].map((v) => `<i style="background:${divColor(v).bg}"></i>`).join('')}</span><span>+1</span></div>`;
  };
})();
