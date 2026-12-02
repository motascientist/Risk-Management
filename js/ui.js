// UI kit: icons, avatars, pills, sparklines, rows, bottom sheet, toast and search. Everything returns HTML
// strings except the pieces that own behavior (sheet, toast, search), which return or manage elements.
'use strict';

(function () {
  const { RM } = window;
  const { esc, fmt, ok } = RM;

  const PATHS = {
    home: '<path d="M4 10.8 12 4l8 6.8V19a1 1 0 0 1-1 1h-4.2v-5.2H9.2V20H5a1 1 0 0 1-1-1z"/>',
    pie: '<path d="M11 4.1A8 8 0 1 0 19.9 13H11z"/><path d="M14.5 3.5a8 8 0 0 1 6 6h-6z"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.3"/>',
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    chevron: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    more: '<path d="M12 5.4v.2M12 11.9v.2M12 18.4v.2" stroke-width="2.8"/>',
    sort: '<path d="M7 5v14m0 0-3-3m3 3 3-3M17 19V5m0 0-3 3m3-3 3 3"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.3"/><path d="M12 11.9v.2" stroke-width="2.6"/>',
    coins: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
    trend: '<path d="m4 16 5-5 4 4 7-8"/><path d="M14.5 7H20v5.5"/>',
    building: '<path d="M5 20V6l7-2v16M12 9l7 2v9M3.5 20h17M8.5 9v.3M8.5 12.5v.3M8.5 16v.3M15.5 14v.3M15.5 17v.3"/>',
    layers: '<path d="m12 4 8 4-8 4-8-4z"/><path d="m4 12 8 4 8-4M4 16l8 4 8-4"/>',
    shield: '<path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6z"/>',
    award: '<circle cx="12" cy="9.5" r="5.5"/><path d="m8.8 14.3-1.3 6 4.5-2.5 4.5 2.5-1.3-6"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>',
    trash: '<path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10 11v5M14 11v5"/>',
  };
  const ARROW = { up: '<svg viewBox="0 0 8 8" aria-hidden="true"><path d="M4 1 7.6 7H.4z"/></svg>', down: '<svg viewBox="0 0 8 8" aria-hidden="true"><path d="M4 7 .4 1h7.2z"/></svg>' };

  const ui = (RM.ui = {});
  ui.icon = (name, cls = '') => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ''}</svg>`;

  // Same ticker root, same color everywhere (PETR3 and PETR4 share it)
  ui.av = (ticker, size = '') => {
    const root = ticker.replace(/\d+$/, '');
    let h = 0;
    for (const ch of root) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `<span class="av ${size} av-${h % 8}" aria-hidden="true">${esc(root.slice(0, 4))}</span>`;
  };

  ui.dir = (v) => (v > 0.00005 ? 'up' : v < -0.00005 ? 'down' : '');
  ui.pill = (v, d = 2, cls = '') => {
    if (!ok(v)) return `<span class="pill ${cls}">—</span>`;
    const dir = ui.dir(v);
    return `<span class="pill ${dir} ${cls}">${ARROW[dir] || ''}${fmt.pct(Math.abs(v), d)}<span class="sr"> ${dir === 'down' ? 'de queda' : dir === 'up' ? 'de alta' : ''}</span></span>`;
  };

  ui.spark = (sp, dir) => {
    if (!sp || sp.length < 2) return '<span class="spark"></span>';
    const w = 64, h = 26, pad = 2;
    const pts = sp.map((v, i) => `${(pad + (i / (sp.length - 1)) * (w - 2 * pad)).toFixed(1)},${(h - pad - (v / 99) * (h - 2 * pad)).toFixed(1)}`).join(' ');
    const d = dir ?? (sp[sp.length - 1] > sp[0] ? 'up' : sp[sp.length - 1] < sp[0] ? 'down' : '');
    return `<svg class="spark ${d}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  };

  // One asset in a list. `sub` replaces the second line; `cols` adds right-aligned cells shown on wide screens.
  // `mid` replaces the sparkline with a metric ({ value, label })
  ui.row = (i, { sub, cols = [], mid } = {}) => `<a class="row ${cols.length ? 'wide' : ''}" href="#/a/${esc(i.t)}" style="--xc:${cols.length}">
    ${ui.av(i.t)}<span class="id"><span class="tk">${esc(i.t)}</span><span class="nm">${sub ?? esc(i.n)}</span></span>
    <span class="mid ${mid ? 'has-mx' : ''}">${ui.spark(i.sp)}${mid ? `<span class="mx"><b>${mid.value}</b><small>${esc(mid.label)}</small></span>` : ''}</span>${cols.map((c) => `<span class="xcol">${c}</span>`).join('')}
    <span class="px"><b>${fmt.brl(i.p)}</b>${ui.pill(i.d1)}</span></a>`;

  ui.secHead = (title, link) => `<div class="sec-head"><h2>${esc(title)}</h2>${link ? `<a href="${link[1]}">${esc(link[0])}</a>` : ''}</div>`;
  ui.skeleton = (h = 120) => `<div class="sk" style="height:${h}px"></div>`;

  // ------------------------------------------------------------ overlays
  const root = () => RM.$('#overlay-root');

  // Bottom sheet on phones, centered dialog on wide screens. Returns a close function.
  ui.sheet = ({ title, sub = '', body = '', mount, onClose }) => {
    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="grab"></div>
      <div class="sh-head"><div style="flex:1;min-width:0"><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
      <button class="icon-btn bare" data-close aria-label="Fechar">${ui.icon('x')}</button></div><div class="sh-body">${body}</div></div>`;
    const before = document.activeElement;
    const close = () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      scrim.remove();
      if (before && before.focus && document.contains(before)) before.focus({ preventScroll: true });
      if (onClose) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    scrim.addEventListener('click', (e) => { if (e.target === scrim || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    root().append(scrim);
    if (mount) mount(RM.$('.sh-body', scrim), close);
    return close;
  };

  let toastTimer = 0;
  ui.toast = (message, { action, onAction, ms = 4200 } = {}) => {
    RM.$$('.toast').forEach((t) => t.remove());
    clearTimeout(toastTimer);
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ''}`;
    if (action) RM.$('button', el).addEventListener('click', () => { el.remove(); onAction(); });
    root().append(el);
    toastTimer = setTimeout(() => el.remove(), ms);
  };

  // ------------------------------------------------------------ search
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  ui.find = (query, limit = 8) => {
    const q = norm(query.trim());
    if (!q) return [];
    const items = RM.U.items;
    const a = items.filter((i) => i.t.startsWith(q));
    const b = items.filter((i) => !i.t.startsWith(q) && norm(i.n).includes(q));
    return a.concat(b).slice(0, limit);
  };

  // `add: true` puts a one-tap add button on each result; otherwise picking a result navigates to it.
  ui.search = ({ placeholder, add = false, inline = false, suggest = [], onChange }) => {
    const wrap = document.createElement('div');
    wrap.className = 'search';
    wrap.innerHTML = `${ui.icon('search')}<input type="search" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search">
      <div class="results ${inline ? 'inline' : ''}" ${inline ? '' : 'hidden'}></div>`;
    const input = RM.$('input', wrap), box = RM.$('.results', wrap);
    let hits = [], on = 0;
    const line = (i, k) => `<div class="row ${k === on && !inline ? 'on' : ''}" data-t="${esc(i.t)}" role="option" style="grid-template-columns:40px minmax(0,1fr) auto ${add ? '36px' : ''};cursor:pointer">
      ${ui.av(i.t)}<span class="id"><span class="tk">${esc(i.t)} <span class="kind-tag">${RM.KIND[i.k]}</span></span><span class="nm">${esc(i.n)}</span></span>
      <span class="px"><b>${fmt.brl(i.p)}</b>${ui.pill(i.d1)}</span>
      ${add ? `<button type="button" class="add-btn ${RM.store.has(i.t) ? 'on' : ''}" data-add="${esc(i.t)}" aria-label="${RM.store.has(i.t) ? 'Remover' : 'Adicionar'} ${esc(i.t)}">${ui.icon(RM.store.has(i.t) ? 'check' : 'plus')}</button>` : ''}</div>`;
    function render() {
      const q = input.value.trim();
      hits = q ? ui.find(q, inline ? 20 : 8) : suggest;
      on = 0;
      if (!q && !inline) { box.hidden = true; return; }
      box.innerHTML = hits.length ? (!q && inline ? '<p class="kicker" style="padding:6px 4px 8px">Mais negociados</p>' : '') + hits.map(line).join('')
        : '<p class="empty">Nenhum ativo encontrado. Tente o ticker (PETR4) ou parte do nome.</p>';
      box.hidden = false;
    }
    input.addEventListener('input', () => { render(); if (onChange) onChange(input.value); });
    input.addEventListener('focus', render);
    input.addEventListener('keydown', (e) => {
      if (box.hidden || !hits.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        on = (on + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length;
        RM.$$('.row', box).forEach((b, k) => b.classList.toggle('on', k === on));
      // In the add sheet, Enter and a tap on the row add; in a search box they open the asset (the + adds)
      } else if (e.key === 'Enter') { e.preventDefault(); act(hits[on].t, inline && add); } else if (e.key === 'Escape' && !inline) { box.hidden = true; }
    });
    box.addEventListener('click', (e) => {
      const plus = e.target.closest('[data-add]');
      const rowEl = e.target.closest('[data-t]');
      if (plus) act(plus.dataset.add, true); else if (rowEl) act(rowEl.dataset.t, inline && add);
    });
    if (!inline) document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) box.hidden = true; });
    function act(t, toggle) {
      if (toggle) {
        if (RM.store.has(t)) RM.store.remove(t); else RM.store.add(t);
        render();
        wrap.dispatchEvent(new CustomEvent('changed', { detail: t, bubbles: true }));
      } else {
        wrap.dispatchEvent(new CustomEvent('picked', { detail: t, bubbles: true }));
        location.hash = `#/a/${t}`;
      }
    }
    wrap.refresh = render;
    wrap.input = input;
    if (inline) render();
    return wrap;
  };
})();
