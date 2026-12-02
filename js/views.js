// Views: Início, Explorar and Sobre. (Ativo and Carteira live in views-detail.js.)
'use strict';

(function () {
  const { RM, Story: S } = window;
  const { $, $$, esc, fmt, ok, ui, charts } = RM;
  const views = (RM.views = {});
  const el = () => $('#view');
  RM.MARK = '<svg class="mark" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="9"/><path d="M7 20l5-6 4 3.5 6.5-8"/><circle cx="22.5" cy="9.5" r="1.9"/></svg>';

  // Screens. Each filter is a fact about the numbers, not a recommendation.
  const FILTERS = (RM.FILTERS = {
    acao: {
      modelos: { label: 'Abaixo dos dois modelos', test: (i) => ok(i.gr) && ok(i.bz) && i.gr < 0 && i.bz < 0, metric: 'gr' },
      cdi: { label: 'Proventos acima do CDI', test: (i, m) => ok(i.dy) && i.dy > m.cdi_12m, metric: 'dy' },
      roe: { label: 'ROE acima de 15%', test: (i) => ok(i.roe) && i.roe > 0.15, metric: 'roe' },
    },
    fii: {
      desconto: { label: 'Abaixo do valor patrimonial', test: (i) => ok(i.pb) && i.pb < 1, metric: 'pb' },
      cdi: { label: 'Rendimento acima do CDI', test: (i, m) => ok(i.dy) && i.dy > m.cdi_12m, metric: 'dy' },
    },
    etf: { cdi: { label: 'Acima do CDI em 12 meses', test: (i, m) => ok(i.r12m) && i.r12m > m.cdi_12m, metric: 'r12m' } },
  });
  const pass = (RM.pass = (kind, key) => (i) => i.k === kind && (!key || FILTERS[kind][key].test(i, RM.U.meta.macro)));

  // A number and its short name, shown on the row in place of the sparkline
  const METRICS = (RM.METRICS = {
    gr: { label: 'vs. Graham', value: (i) => fmt.spct(i.gr, 0), head: 'vs. Graham' },
    bz: { label: 'vs. Bazin', value: (i) => fmt.spct(i.bz, 0), head: 'vs. Bazin' },
    dy: { label: 'DY 12 meses', value: (i) => fmt.pct(i.dy), head: 'DY' },
    pe: { label: 'P/L', value: (i) => fmt.num(i.pe, 1), head: 'P/L' },
    pb: { label: 'P/VP', value: (i) => fmt.num(i.pb), head: 'P/VP' },
    roe: { label: 'ROE', value: (i) => fmt.pct(i.roe), head: 'ROE' },
    mc: { label: 'valor', value: (i) => fmt.big(i.mc), head: 'Valor' },
    r12m: { label: '12 meses', value: (i) => fmt.spct(i.r12m), head: '12 meses' },
    vol: { label: 'volatilidade', value: (i) => fmt.pct(i.vol), head: 'Vol.' },
    beta: { label: 'beta', value: (i) => fmt.num(i.beta), head: 'Beta' },
  });

  // ------------------------------------------------------------ Início
  views.home = async () => {
    const U = RM.U, m = U.meta.macro;
    const stocks = U.items.filter((i) => i.k === 'acao');
    const up = stocks.filter((i) => i.d1 > 0).length, down = stocks.filter((i) => i.d1 < 0).length;
    const liquid = stocks.filter((i) => i.liq >= 5e6 && ok(i.d1));
    const movers = { up: [...liquid].sort((a, b) => b.d1 - a.d1).slice(0, 10), down: [...liquid].sort((a, b) => a.d1 - b.d1).slice(0, 10) };
    const count = (kind, key) => U.items.filter(pass(kind, key)).length;
    const colls = [
      ['target', count('acao', 'modelos'), 'ações abaixo do preço justo nos dois modelos', '#/explorar/acao/modelos'],
      ['coins', count('acao', 'cdi'), 'ações pagaram mais que o CDI em proventos', '#/explorar/acao/cdi'],
      ['award', count('acao', 'roe'), 'ações com ROE acima de 15%', '#/explorar/acao/roe'],
      ['building', count('fii', 'desconto'), 'FIIs abaixo do valor patrimonial', '#/explorar/fii/desconto'],
      ['coins', count('fii', 'cdi'), 'FIIs renderam mais que o CDI', '#/explorar/fii/cdi'],
      ['layers', count('etf', 'cdi'), 'ETFs acima do CDI em 12 meses', '#/explorar/etf/cdi'],
    ];
    const mover = (i) => `<a class="card mover" href="#/a/${esc(i.t)}"><div class="top">${ui.av(i.t, 'sm')}<b>${esc(i.t)}</b></div>${ui.spark(i.sp)}<div class="bot"><b>${fmt.brl(i.p)}</b>${ui.pill(i.d1)}</div></a>`;
    const chip = (label, value) => `<div class="stat-chip"><span>${label}</span><b>${value}</b></div>`;

    el().innerHTML = `<header class="topbar"><span class="brand mobile-only">${RM.MARK}<span>Risk Management</span></span><h1 class="desktop-only">Início</h1>
        <a class="icon-btn mobile-only" href="#/sobre" aria-label="Sobre e ajustes">${ui.icon('info')}</a></header>
      <div id="home-search"></div>
      <div class="cols enter" style="margin-top:8px">
        <div class="main">
          <div class="o" id="pf-slot" style="order:1"><div class="card pf-card">${ui.skeleton(190)}</div></div>
          <section class="sec o" style="order:3">
            <div class="sec-head"><h2>Destaques do pregão</h2><div class="seg" id="mv-seg"><button type="button" data-m="up" aria-pressed="true">Altas</button><button type="button" data-m="down" aria-pressed="false">Quedas</button></div></div>
            <div class="scroller" id="movers">${movers.up.map(mover).join('')}</div>
            <p class="how" style="margin-top:10px">Entre as ações com mais de R$ 5 milhões negociados por dia.</p>
          </section>
          <section class="sec o" style="order:4">${ui.secHead('Para explorar')}
            <div class="tiles">${colls.map(([ic, k, label, href]) => `<a class="card coll" href="${href}"><span class="ic">${ui.icon(ic)}</span><b>${k}</b><span>${label}</span></a>`).join('')}</div>
          </section>
        </div>
        <aside class="side">
          <section class="card pad stack sec o" style="order:2">
            <div class="story"><div class="head"><p class="kicker">Mercado · ${fmt.date(U.meta.price_date)}</p><h2 class="say">${esc(S.marketHeadline(stocks))}</h2></div></div>
            ${charts.breadth(down, stocks.length - up - down, up)}
            <div class="chips scroll">${chip('Selic', fmt.pct(m.selic, 2))}${chip('CDI 12 meses', fmt.pct(m.cdi_12m))}${chip('IPCA 12 meses', fmt.pct(m.ipca_12m))}${chip(`IPCA+ ${m.ipca_plus_due.slice(0, 4)}`, fmt.pct(m.ipca_plus, 2))}</div>
          </section>
          <section class="sec o" style="order:5">${ui.secHead('Mais negociados', ['Ver todos', '#/explorar'])}
            <div class="card list">${U.items.slice(0, 6).map((i) => ui.row(i)).join('')}</div>
          </section>
        </aside>
      </div>`;

    const search = ui.search({ placeholder: 'Buscar ação, FII ou ETF', add: true });
    $('#home-search').append(search);
    search.addEventListener('changed', (e) => {
      const t = e.detail;
      ui.toast(RM.store.has(t) ? `${t} adicionada à carteira` : `${t} removida da carteira`, { action: 'Ver carteira', onAction: () => { location.hash = '#/carteira'; } });
      fillPortfolio();
    });
    $('#mv-seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]');
      if (!b) return;
      $$('#mv-seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#movers').innerHTML = movers[b.dataset.m].map(mover).join('');
      $('#movers').scrollLeft = 0;
    });
    await fillPortfolio();
  };

  // The portfolio at a glance, or the invitation to build one
  async function fillPortfolio() {
    const slot = $('#pf-slot');
    if (!slot) return;
    const { list, assets } = await RM.data.positions();
    if (!$('#pf-slot')) return;                                // the user left while it loaded
    if (!assets.length) {
      slot.innerHTML = `<section class="card pf-empty">
        <div class="art"><svg viewBox="0 0 320 86" preserveAspectRatio="none" width="100%" height="86" aria-hidden="true"><path d="M0 66 40 58 80 62 120 44 160 50 200 30 240 36 280 18 320 22V86H0z" fill="var(--brand)" opacity="0.18"/><path d="M0 66 40 58 80 62 120 44 160 50 200 30 240 36 280 18 320 22" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linejoin="round"/></svg></div>
        <h2>Monte sua carteira</h2><p class="muted">Escolha ações, FIIs e ETFs e veja quanto o conjunto rende e oscila.</p>
        <a class="btn" href="#/carteira">${ui.icon('plus')}Adicionar ativos</a></section>`;
      return;
    }
    const bench = await RM.data.bench();
    const pf = window.RMath.portfolio(list, assets, bench.history, RM.U.meta.macro.cdi_12m);
    const move = assets.reduce((s, a, i) => s + pf.w[i] * (RM.U.byT.get(a.ticker)?.d1 || 0), 0);
    slot.innerHTML = `<a class="card pf-card" href="#/carteira">
      <span class="kicker">Minha carteira</span>
      <span class="value">${pf.total ? fmt.brl(pf.total, 0) : `${assets.length} ${assets.length === 1 ? 'ativo' : 'ativos'}`}</span>
      <span class="line">${ui.pill(move, 2, 'lg')}<span class="muted">${pf.total ? `${fmt.sbrl(pf.total - pf.total / (1 + move))} no último pregão` : 'no último pregão · pesos iguais'}</span></span>
      ${pf.enough ? '<div class="chart" id="pf-mini"></div>' : ''}
      <span class="foot"><span>${pf.enough ? `12 meses ${fmt.spct(pf.ret)} · CDI ${fmt.spct(RM.U.meta.macro.cdi_12m)}` : 'Histórico em comum ainda curto'}</span><b>Ver carteira${ui.icon('chevron')}</b></span></a>`;
    if (pf.enough) {
      const draw = () => { const c = $('#pf-mini'); if (c) charts.mini(c, window.RMath.cumulative(pf.rp)); };
      draw();
      RM.onResize = draw;
    }
  }

  // ------------------------------------------------------------ Explorar
  const SORTS = {
    acao: [['liq', -1, 'Mais negociados'], ['d1', -1, 'Maiores altas do dia'], ['d1', 1, 'Maiores quedas do dia'], ['mc', -1, 'Maior valor de mercado'], ['dy', -1, 'Maior dividend yield'],
      ['pe', 1, 'Menor P/L'], ['pb', 1, 'Menor P/VP'], ['roe', -1, 'Maior ROE'], ['gr', 1, 'Mais abaixo de Graham'], ['bz', 1, 'Mais abaixo de Bazin'], ['r12m', -1, 'Maior alta em 12 meses']],
    fii: [['liq', -1, 'Mais negociados'], ['d1', -1, 'Maiores altas do dia'], ['d1', 1, 'Maiores quedas do dia'], ['dy', -1, 'Maior rendimento'], ['pb', 1, 'Menor P/VP'], ['mc', -1, 'Maior patrimônio'], ['r12m', -1, 'Maior alta em 12 meses']],
    etf: [['liq', -1, 'Mais negociados'], ['d1', -1, 'Maiores altas do dia'], ['d1', 1, 'Maiores quedas do dia'], ['r12m', -1, 'Maior alta em 12 meses'], ['vol', 1, 'Menor volatilidade']],
  };
  const COLS = { acao: ['pe', 'pb', 'dy', 'gr'], fii: ['pb', 'dy', 'mc'], etf: ['r12m', 'vol', 'beta'] };
  const ASCENDING = new Set(['pe', 'pb', 'gr', 'bz', 'vol']);         // columns where the smaller number comes first
  const ex = { kind: 'acao', filter: null, sort: 0, col: null, q: '' };

  views.explore = (kind, filter) => {
    const U = RM.U;
    if (kind && FILTERS[kind]) {
      if (kind !== ex.kind || (filter || null) !== ex.filter) { ex.sort = 0; ex.col = null; }
      ex.kind = kind; ex.filter = FILTERS[kind][filter] ? filter : null;
    }
    const all = U.items.filter((i) => i.k === ex.kind);
    el().innerHTML = `<header class="topbar"><h1>Explorar</h1></header>
      <div class="enter">
        <p class="say" style="margin-bottom:14px">${esc(S.exploreHeadline(ex.kind, all, U.meta.macro))}</p>
        <div class="search narrow">${ui.icon('search')}<input type="search" id="ex-q" placeholder="Buscar por ticker ou nome" aria-label="Buscar por ticker ou nome" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(ex.q)}"></div>
        <div style="margin-top:14px" class="seg wide" role="group" aria-label="Tipo de ativo">
          ${['acao', 'fii', 'etf'].map((k) => `<button type="button" data-kind="${k}" aria-pressed="${ex.kind === k}">${RM.KINDS[k]}</button>`).join('')}</div>
        <div class="chips scroll" style="margin-top:12px" id="ex-chips">${Object.entries(FILTERS[ex.kind]).map(([k, f]) => `<button type="button" class="chip" data-filter="${k}" aria-pressed="${ex.filter === k}">${f.label} <b>${all.filter(pass(ex.kind, k)).length}</b></button>`).join('')}</div>
        <div id="ex-list"></div>
      </div>`;
    $('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-kind]'); if (b) location.hash = `#/explorar/${b.dataset.kind}`; });
    $('#ex-chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (b) location.hash = `#/explorar/${ex.kind}${ex.filter === b.dataset.filter ? '' : '/' + b.dataset.filter}`;
    });
    $('#ex-q').addEventListener('input', (e) => { ex.q = e.target.value; renderList(); });
    renderList();
  };

  function renderList() {
    const U = RM.U, box = $('#ex-list');
    const [key, dir, sortLabel] = ex.col ? [ex.col.key, ex.col.dir, `${METRICS[ex.col.key].head} ${ex.col.dir > 0 ? '↑' : '↓'}`] : SORTS[ex.kind][ex.sort];
    const searching = ex.q.trim().length > 0;
    const items = searching ? ui.find(ex.q, 40) : U.items.filter(pass(ex.kind, ex.filter)).sort((a, b) => {
      const x = a[key], y = b[key];
      if (!ok(x)) return 1; if (!ok(y)) return -1;
      return (x - y) * dir;
    });
    const metricKey = METRICS[key] ? key : ex.filter ? FILTERS[ex.kind][ex.filter].metric : null;
    const cols = COLS[ex.kind];
    const noun = { acao: ['ação', 'ações'], fii: ['FII', 'FIIs'], etf: ['ETF', 'ETFs'] }[ex.kind];
    box.innerHTML = `<div class="list-head"><span>${searching ? `${items.length} ${items.length === 1 ? 'resultado' : 'resultados'}` : `${items.length} ${items.length === 1 ? noun[0] : noun[1]}`}</span>
        ${searching ? '' : `<button type="button" class="sort-btn" id="ex-sort">${esc(sortLabel)}${ui.icon('sort')}</button>`}</div>
      ${items.length ? `<div class="card list">
        ${searching ? '' : `<div class="thead" style="--xc:${cols.length}"><span class="h-asset">Ativo</span><span>30 dias</span>${cols.map((c) => `<button type="button" data-col="${c}" class="${key === c ? 'on' : ''}" title="Ordenar por ${METRICS[c].head}">${METRICS[c].head}${key === c ? (dir > 0 ? ' ↑' : ' ↓') : ''}</button>`).join('')}<span style="text-align:right">Preço</span></div>`}
        ${items.map((i) => ui.row(i, {
          cols: searching ? [] : cols.map((c) => METRICS[c].value(i)),
          mid: !searching && metricKey && ok(i[metricKey]) ? { value: METRICS[metricKey].value(i), label: METRICS[metricKey].label } : null,
          sub: searching ? `${esc(i.n)} · ${RM.KIND[i.k]}` : esc(i.n),
        })).join('')}</div>`
        : `<div class="card pad"><p class="muted">Nenhum ativo encontrado. Tente o ticker (PETR4) ou parte do nome.</p></div>`}
      ${ex.kind === 'acao' && !searching ? '<p class="how" style="margin-top:12px">vs. Graham e vs. Bazin: distância da cotação ao preço justo de cada modelo. Negativo = cotação abaixo do modelo.</p>' : ''}`;
    const sortBtn = $('#ex-sort');
    if (sortBtn) sortBtn.addEventListener('click', () => {
      const close = ui.sheet({ title: 'Ordenar', body: SORTS[ex.kind].map(([, , label], k) => `<button type="button" class="opt" data-sort="${k}"><span>${esc(label)}</span>${k === ex.sort ? ui.icon('check') : ''}</button>`).join(''),
        mount: (body) => body.addEventListener('click', (e) => { const b = e.target.closest('[data-sort]'); if (b) { ex.sort = +b.dataset.sort; ex.col = null; close(); renderList(); } }) });
    });
    const thead = $('.thead', box);
    if (thead) thead.addEventListener('click', (e) => {
      const b = e.target.closest('[data-col]');
      if (!b) return;
      const k = b.dataset.col;
      ex.col = { key: k, dir: ex.col && ex.col.key === k ? -ex.col.dir : (ASCENDING.has(k) ? 1 : -1) };
      renderList();
    });
  }

  // ------------------------------------------------------------ Sobre
  views.about = () => {
    const U = RM.U, m = U.meta.macro, theme = RM.store.prefs().theme;
    el().innerHTML = `<header class="topbar"><button class="icon-btn mobile-only" data-back aria-label="Voltar">${ui.icon('back')}</button><h1>Sobre</h1></header>
      <div class="cols enter" style="margin-top:8px">
        <div class="main">
          <section class="card pad stack o" style="order:1"><p class="kicker">Aparência</p>
            <div class="seg wide" id="theme-seg">${[['auto', 'Sistema'], ['light', 'Claro'], ['dark', 'Escuro']].map(([k, l]) => `<button type="button" data-theme="${k}" aria-pressed="${theme === k}">${l}</button>`).join('')}</div></section>
          <section class="card pad stack sec o" style="order:3"><p class="kicker">Como os números são calculados</p>
            <div class="prose">
              <p><b>Graham.</b> Preço justo = √(22,5 × lucro por ação × valor patrimonial por ação). O lucro é o dos últimos 12 meses; exige lucro e patrimônio positivos.</p>
              <p><b>Bazin.</b> Preço justo = proventos por ação ÷ 6%. Os proventos são os dividendos e juros sobre capital próprio pagos nos últimos 12 meses.</p>
              <p><b>Risco.</b> Calculado sobre as variações diárias de 12 meses: volatilidade anual (desvio-padrão × √252), VaR histórico de 95% em 1 dia, beta contra o BOVA11 e Sharpe contra o CDI.</p>
              <p><b>Carteira.</b> Os pesos de hoje são aplicados a todo o histórico em comum dos ativos. Sem quantidades, os pesos são iguais.</p>
              <p><b>Limites.</b> Os preços são ajustados por desdobramento, grupamento e bonificação, lidos do arquivo da B3. Dividendos e juros sobre capital próprio não entram: os retornos são só de preço.</p>
            </div></section>
        </div>
        <aside class="side">
          <section class="card pad stack sec o" style="order:2"><p class="kicker">Dados</p>
            <dl class="facts">
              <div><dt>Pregão</dt><dd>${fmt.date(U.meta.price_date)}</dd></div>
              <div><dt>Atualizado em</dt><dd>${fmt.date(U.meta.generated_at.slice(0, 10))}</dd></div>
              <div><dt>Ativos</dt><dd>${U.meta.counts.acao} ações · ${U.meta.counts.fii} FIIs · ${U.meta.counts.etf} ETFs</dd></div>
              <div><dt>Cotações</dt><dd>B3</dd></div>
              <div><dt>Balanços, FIIs e ETFs</dt><dd>CVM</dd></div>
              <div><dt>Selic, CDI e IPCA</dt><dd>Banco Central</dd></div>
              <div><dt>Tesouro IPCA+ ${m.ipca_plus_due.slice(0, 4)}</dt><dd>Tesouro Nacional</dd></div>
            </dl>
            <p class="how">Entram os ativos com mais de R$ 200 mil negociados por dia.</p></section>
          <section class="card pad stack sec o" style="order:4"><p class="kicker">Seus dados</p>
            <p class="how">A carteira fica salva só neste aparelho. Não há conta, servidor nem rastreamento.</p>
            <button type="button" class="btn ghost sm" id="wipe" style="justify-self:start">${ui.icon('trash')}Apagar carteira deste aparelho</button></section>
        </aside>
      </div>`;
    $('#theme-seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-theme]');
      if (!b) return;
      RM.store.setPref('theme', b.dataset.theme);
      RM.applyTheme();
      $$('#theme-seg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    $('#wipe').addEventListener('click', () => {
      const before = JSON.parse(JSON.stringify(RM.store.list()));
      if (!before.length) { ui.toast('A carteira já está vazia'); return; }
      RM.store.clear();
      ui.toast('Carteira apagada', { action: 'Desfazer', onAction: () => { before.forEach((entry, index) => RM.store.restore({ entry, index })); ui.toast('Carteira restaurada'); } });
    });
  };
})();
