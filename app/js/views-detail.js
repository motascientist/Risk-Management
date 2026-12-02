// Views: Ativo and Carteira, plus the position sheet they share.
'use strict';

(function () {
  const { RM, Story: S, RMath: M } = window;
  const { $, $$, esc, fmt, ok, ui, charts, views } = RM;
  const el = () => $('#view');

  const RANGES = [['1M', 21, 'em 1 mês', 'Em 1 mês'], ['3M', 63, 'em 3 meses', 'Em 3 meses'], ['6M', 126, 'em 6 meses', 'Em 6 meses'], ['1A', 252, 'em 12 meses', 'Em 12 meses'], ['2A', 504, 'em 2 anos', 'Em 2 anos']];
  const card = (order, kicker, say, body, how = '') => `<section class="card pad story sec o" style="order:${order}">
    <div class="head"><p class="kicker">${kicker}</p>${say ? `<h2 class="say">${esc(say)}</h2>` : ''}</div>${body}${how ? `<p class="how">${how}</p>` : ''}</section>`;
  const stats = (pairs, colsCss = '') => `<dl class="grid-stats" ${colsCss ? `style="grid-template-columns:${colsCss}"` : ''}>${pairs.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const facts = (pairs) => `<dl class="facts">${pairs.filter((p) => p && p[1]).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const key = (items) => `<div class="key">${items.map(([cls, label, value]) => `<span><i ${cls === 'ref' ? 'class="dash"' : `style="background:var(--${cls})"`}></i>${esc(label)}${value != null ? ` <b>${value}</b>` : ''}</span>`).join('')}</div>`;
  const keepScroll = async (fn) => { const y = window.scrollY; await fn(); window.scrollTo(0, y); };

  // ------------------------------------------------------------ position sheet
  views.positionSheet = (t, done) => {
    const a = RM.U.byT.get(t), mine = RM.store.get(t);
    if (!a || !mine) return;
    const close = ui.sheet({
      title: t, sub: a.n,
      body: `<div class="field"><label for="f-q">Quantidade</label><div class="in">
          <button type="button" class="step" data-step="-1" aria-label="Diminuir">${ui.icon('minus')}</button>
          <input id="f-q" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="${mine.q ?? ''}">
          <button type="button" class="step" data-step="1" aria-label="Aumentar">${ui.icon('plus')}</button></div></div>
        <div class="field"><label for="f-pm">Preço médio de compra (opcional)</label><div class="in">
          <input id="f-pm" type="text" inputmode="decimal" placeholder="${fmt.num(a.p)}" value="${mine.pm ? fmt.num(mine.pm) : ''}"></div></div>
        <div class="summary" id="f-sum"></div>
        <button type="button" class="btn wide" id="f-save">Salvar</button>
        <button type="button" class="btn wide danger" id="f-rm">Remover da carteira</button>`,
      mount: (body) => {
        const q = $('#f-q', body), pm = $('#f-pm', body), sum = $('#f-sum', body);
        const read = () => ({ q: Math.max(0, Math.floor(+q.value || 0)), pm: parseFloat(String(pm.value).replace(/\./g, '').replace(',', '.')) || 0 });
        const refresh = () => {
          const v = read();
          if (!v.q) { sum.innerHTML = 'Sem quantidade, o ativo entra na carteira com peso igual aos demais.'; return; }
          const value = v.q * a.p;
          sum.innerHTML = `<span>Valor atual <b>${fmt.brl(value)}</b></span>${v.pm ? `<span>Resultado sobre o preço médio <b class="${ui.dir(value - v.q * v.pm)}">${fmt.sbrl(value - v.q * v.pm, 2)} (${fmt.spct(a.p / v.pm - 1)})</b></span>` : ''}`;
        };
        body.addEventListener('input', refresh);
        body.addEventListener('click', (e) => {
          const st = e.target.closest('[data-step]');
          if (st) { q.value = Math.max(0, (Math.floor(+q.value) || 0) + +st.dataset.step); refresh(); }
        });
        $('#f-save', body).addEventListener('click', () => {
          const v = read();
          RM.store.update(t, { q: v.q || null, pm: v.q && v.pm ? v.pm : null });
          close();
          ui.toast('Posição atualizada');
          if (done) done();
        });
        $('#f-rm', body).addEventListener('click', () => {
          const gone = RM.store.remove(t);
          close();
          ui.toast(`${t} removida da carteira`, { action: 'Desfazer', onAction: () => { RM.store.restore(gone); if (done) done(); } });
          if (done) done();
        });
        refresh();
      },
    });
  };

  // ------------------------------------------------------------ Ativo
  views.asset = async (t) => {
    const U = RM.U, m = U.meta.macro, host = el();
    if (!host.dataset.asset || host.dataset.asset !== t) host.innerHTML = `<header class="topbar"><button class="icon-btn" data-back aria-label="Voltar">${ui.icon('back')}</button></header>${ui.skeleton(64)}<div style="height:14px"></div>${ui.skeleton(260)}`;
    const a = await RM.data.asset(t);
    if (!a) {
      host.innerHTML = `<header class="topbar"><button class="icon-btn" data-back aria-label="Voltar">${ui.icon('back')}</button><h1>${esc(t)}</h1></header>
        <div class="card pad"><p class="muted">Este ativo não está nos dados do pregão de ${fmt.date(U.meta.price_date)}. Entram os ativos com mais de R$ 200 mil negociados por dia.</p></div>`;
      return;
    }
    host.dataset.asset = t;
    const u = U.byT.get(t) || {};
    const mine = RM.store.get(t);
    const v = a.valuation, f = a.fii, e = a.etf, fu = a.fundamentals, r = a.risk;
    const hist = a.history;
    // A range is offered when the history covers at least 90% of it; a newly listed asset gets "Tudo"
    const ranges = RANGES.filter(([, n]) => hist.d.length - 1 >= n * 0.9);
    if (!ranges.length || hist.d.length - 1 < 21) ranges.splice(0, ranges.length, ['Tudo', hist.d.length - 1, null, null]);
    let range = ranges.find(([id]) => id === '1A') || ranges[ranges.length - 1];
    const amount = mine && mine.q > 0 ? mine.q * a.price : null;
    const rets = [...M.returnsByDate(hist).values()];
    const year = hist.c.slice(-M.YEAR - 1);
    const lo52 = Math.min(...year), hi52 = Math.max(...year);
    const draws = [];
    const nominalIpca = (1 + m.ipca_12m) * (1 + m.ipca_plus) - 1;
    const yieldBars = (label, dy) => charts.hbars([{ label, v: dy || 0, text: fmt.pct(dy || 0), main: true }, { label: 'CDI em 12 meses', v: m.cdi_12m, text: fmt.pct(m.cdi_12m) },
      { label: `Tesouro IPCA+ ${m.ipca_plus_due.slice(0, 4)} (IPCA + ${fmt.pct(m.ipca_plus, 2)})`, v: nominalIpca, text: fmt.pct(nominalIpca) }]);

    const riskCard = r && rets.length >= 60 ? card(10, 'Quanto oscila', S.riskStory(r, amount), `<div class="chart" id="hist"></div>${key([['c2', '5% piores pregões'], ['c1', 'demais pregões']])}
        <div class="stack" style="gap:10px;margin-top:4px"><p class="kicker">Faixa de 52 semanas</p>${charts.range52(lo52, hi52, a.price)}</div>
        ${stats([['Volatilidade', fmt.pct(r.vol)], ['Beta', fmt.num(r.beta)], ['Maior queda', fmt.pct(Math.abs(r.max_drawdown))]])}`,
      `${esc(S.betaStory(r.beta) || '')} Volatilidade anual, beta e maior queda medidos em 12 meses de pregões.`) : '';
    if (riskCard) draws.push(() => charts.histogram($('#hist'), rets, r.var95));

    // ---- sections that depend on the kind of asset
    let main = '', side = '';
    if (a.kind === 'acao' && v) {
      const marks = [{ label: 'Cotação', v: a.price, cls: 'price' }];
      if (ok(v.graham)) marks.push({ label: 'Graham', v: v.graham, cls: 'a' });
      if (ok(v.bazin)) marks.push({ label: 'Bazin', v: v.bazin, cls: 'b' });
      if (marks.length > 1) draws.push(() => charts.ruler($('#ruler'), marks));
      main += card(2, 'Preço e valor', S.headline(a, m), `${marks.length > 1 ? '<div class="chart" id="ruler"></div>' : ''}
        <details class="calc"><summary>Como a conta é feita${ui.icon('chevron')}</summary><div class="body">
          <p><b>Graham: ${fmt.brl(v.graham)}.</b> √(22,5 × LPA × VPA) = √(22,5 × ${fmt.num(v.eps)} × ${fmt.num(v.bvps)}). Lucro por ação dos 12 meses até ${fmt.date(fu.ltm_end)}; valor patrimonial em ${fmt.date(fu.equity_date)}. Exige lucro e patrimônio positivos.</p>
          <p><b>Bazin: ${fmt.brl(v.bazin)}.</b> Proventos por ação ÷ 6% = ${fmt.num(v.dps)} ÷ 0,06. ${v.dps_source === 'paid_ltm' ? `Dividendos e JCP pagos nos 12 meses até ${fmt.date(fu.paid_end)}` : `Dividendos e JCP declarados em ${fu.year}`}.</p></div></details>`,
        'Graham estima o preço pelo lucro e pelo patrimônio; Bazin, pelos proventos pagos. São modelos de premissa fixa, não previsão.');
      side += card(4, 'Indicadores', S.multiplesStory(v), stats([['P/L', fmt.num(v.pe, 1)], ['P/VP', fmt.num(v.pb)], ['Dividend yield', fmt.pct(v.dy)], ['ROE', fmt.pct(v.roe)], ['Margem líquida', fmt.pct(v.margin)], ['Valor de mercado', fmt.big(u.mc)]]));
      const crit = S.criteria(a, a.liquidity);
      if (crit.length) {
        side += card(5, 'Critérios', S.criteriaHeadline(crit), `<div class="checks">${crit.map((c) => `<div class="check ${c.pass ? 'yes' : 'no'}"><span class="mk">${ui.icon(c.pass ? 'check' : 'x')}</span><div><b>${esc(c.label)}</b>${c.detail ? `<span>${esc(c.detail)}</span>` : ''}</div></div>`).join('')}</div>`,
          'Critérios fixos, iguais para todas as ações. São fatos sobre os números, não recomendação.');
      }
      main += card(6, 'Quanto paga', S.yieldStory(v, a.price, m, a.unit_composition ? 'unit' : 'ação'), yieldBars(`${a.ticker}: proventos em 12 meses`, v.dy),
        'Proventos são dividendos e juros sobre capital próprio. O CDI e o Tesouro são a renda fixa de referência.');
      const annual = a.annual || [];
      if (annual.length >= 2) {
        const years = annual.map((y) => y.y);
        draws.push(() => charts.bars($('#paid-bars'), { labels: years, series: [{ name: 'Proventos pagos', cls: '', values: annual.map((y) => y.paid) }] }));
        main += card(7, 'Proventos por ano', S.payoutHistoryStory(annual), '<div class="chart" id="paid-bars"></div>', 'Total pago pela empresa em cada ano, segundo o fluxo de caixa entregue à CVM.');
        draws.push(() => charts.bars($('#profit-bars'), { labels: years, series: [{ name: 'Receita', cls: '', values: annual.map((y) => y.revenue) }, { name: 'Lucro', cls: 's2', values: annual.map((y) => y.profit) }] }));
        main += card(8, 'Quanto lucra', S.qualityStory(v, fu), `<div class="chart" id="profit-bars"></div>${key([['c1', 'Receita'], ['c2', 'Lucro']])}`,
          `${esc(S.historyStory(annual) || '')} Balanço ${fu.scope === 'con' ? 'consolidado' : 'individual'}: anual até ${fu.year}, trimestral até ${fmt.date(fu.ltm_end)}.`);
      } else {
        main += card(8, 'Quanto lucra', S.qualityStory(v, fu), stats([['Lucro em 12 meses', fmt.big(fu.profit_ltm)], ['Receita em 12 meses', fmt.big(fu.revenue_ltm)], ['Patrimônio', fmt.big(fu.equity)]]));
      }
      const debt = S.debtStory(fu);
      if (debt) {
        main += card(9, 'Quanto deve', debt, fu.net_debt > 0
          ? charts.hbars([{ label: 'Dívida líquida', v: fu.net_debt, text: fmt.big(fu.net_debt), main: true }, ok(fu.ebit_ltm) && fu.ebit_ltm > 0 ? { label: 'Lucro operacional em 12 meses', v: fu.ebit_ltm, text: fmt.big(fu.ebit_ltm) } : null, { label: 'Patrimônio', v: Math.max(fu.equity, 0), text: fmt.big(fu.equity) }].filter(Boolean))
          : '', 'Dívida líquida: empréstimos e financiamentos menos caixa e aplicações financeiras.');
      }
      main += riskCard;
      const company = U.items.filter((i) => i.k === 'acao' && i.s && i.s === a.sector && i.n !== a.name);
      const seen = new Set();
      const peers = company.filter((i) => (seen.has(i.n) ? false : seen.add(i.n))).sort((x, y) => (y.mc || 0) - (x.mc || 0));
      if (peers.length) {
        main += card(11, `No setor · ${esc(a.sector)}`, S.peersStory(a, a.sector, peers),
          `<div class="list flush">${peers.slice(0, 5).map((i) => ui.row(i, { mid: { value: fmt.num(i.pe, 1), label: 'P/L' } })).join('')}</div>`);
      }
      side += card(12, 'Sobre', '', facts([['Empresa', esc(a.legal ? a.legal.replace(/\s+/g, ' ') : a.name)], ['CNPJ', esc(a.cnpj)], ['Setor', esc(a.sector)], ['Listagem', esc(a.segment)], ['Classe', esc(a.share_class)],
        a.unit_composition ? ['Unit', esc(a.unit_composition)] : null, ['Ações emitidas', fmt.int(fu.shares)]]));
    } else if (a.kind === 'fii' && f) {
      draws.push(() => charts.ruler($('#ruler'), [{ label: 'Cotação', v: a.price, cls: 'price' }, { label: 'Valor patrimonial', v: f.nav, cls: 'a' }]));
      main += card(2, 'Preço e valor', S.headline(a, m), '<div class="chart" id="ruler"></div>', `Valor patrimonial por cota do informe mensal de ${fmt.date(f.ref)}, entregue à CVM pelo administrador.`);
      side += card(4, 'Indicadores', '', stats([['P/VP', fmt.num(f.pvp)], ['DY 12 meses', fmt.pct(f.dy_12m)], ['Valor patrimonial', fmt.brl(f.nav)], ['Patrimônio', fmt.big(f.equity)], ['Cotistas', fmt.int(f.holders)], ['Negociação/dia', fmt.big(a.liquidity)]]));
      main += card(5, 'Quanto paga', S.fiiYieldStory(f, a.price, m), yieldBars(`${a.ticker}: rendimentos em 12 meses`, f.dy_12m), 'O CDI e o Tesouro são a renda fixa de referência.');
      const dist = (f.dist || []).slice(-12);
      if (dist.length >= 2) {
        draws.push(() => charts.bars($('#dist-bars'), { labels: dist.map((x) => fmt.monthYear(x.m + '-01').slice(0, 3)), series: [{ name: 'Rendimento por cota', cls: '', values: dist.map((x) => x.v) }], format: (x) => fmt.brl(x, 3), highlightLast: true }));
        main += card(6, 'Rendimento mensal', S.fiiMonthlyStory(dist), '<div class="chart" id="dist-bars"></div>', 'Estimado pelos informes mensais: rendimento sobre o patrimônio × valor patrimonial da cota.');
      }
      main += riskCard;
      const peers = U.items.filter((i) => i.k === 'fii' && i.s && i.s === a.segment && i.t !== t).sort((x, y) => (y.mc || 0) - (x.mc || 0));
      if (peers.length && !['Outros', 'Multicategoria'].includes(a.segment)) {
        main += card(11, `No segmento · ${esc(a.segment)}`, '', `<div class="list flush">${peers.slice(0, 5).map((i) => ui.row(i, { mid: { value: fmt.num(i.pb), label: 'P/VP' } })).join('')}</div>`);
      }
      side += card(9, 'Sobre', '', facts([['Fundo', esc(f.legal)], ['CNPJ', esc(f.cnpj)], ['Segmento', esc(f.segment)], ['Gestão', esc(f.management)], ['Administrador', esc(f.admin)],
        ['Cotas emitidas', fmt.int(f.units)], ['Taxa de administração no mês', fmt.pct(f.fee_month, 3)]]));
    } else if (a.kind === 'etf') {
      const bench = await RM.data.bench();
      const d = hist.d.filter((x) => bench.cdiAt.has(x)).slice(-M.YEAR - 1);
      if (d.length > 30) {
        const at = new Map(hist.d.map((x, i) => [x, hist.c[i]]));
        const series = [{ name: a.ticker, cls: '', values: d.map((x) => at.get(x) / at.get(d[0]) - 1) }];
        if (t !== 'BOVA11') series.push({ name: 'Ibovespa', cls: 's2', values: d.map((x) => bench.ibovAt.get(x) / bench.ibovAt.get(d[0]) - 1) });
        series.push({ name: 'CDI', cls: 'ref', values: d.map((x) => bench.cdiAt.get(x) / bench.cdiAt.get(d[0]) - 1) });
        draws.push(() => charts.compare($('#cmp'), { dates: d, series }));
        main += card(2, 'Contra a renda fixa e a bolsa', S.headline(a, m), `<div class="chart" id="cmp"></div>${key(series.map((s) => [s.cls === 's2' ? 'c2' : s.cls === 'ref' ? 'ref' : 'c1', s.name, fmt.spct(s.values[s.values.length - 1])]))}`,
          'Variação de preço desde o início do período. O Ibovespa é medido pelo BOVA11.');
      } else {
        main += card(2, 'Contra a renda fixa', S.headline(a, m), '');
      }
      main += riskCard;
      side += card(4, 'Indicadores', '', stats([['12 meses', fmt.spct(a.returns?.r12m)], ['1 mês', fmt.spct(a.returns?.r1m)], ['Volatilidade', fmt.pct(r?.vol)], ['Beta', fmt.num(r?.beta)], ['Patrimônio', e ? fmt.big(e.equity) : '—'], ['Negociação/dia', fmt.big(a.liquidity)]]));
      side += card(6, 'Sobre', '', facts([['Fundo', esc(e ? e.name : a.name)], e && e.manager ? ['Gestora', esc(e.manager)] : null, ['Tipo', 'Fundo de índice (ETF)']]));
    }
    if (!(a.kind === 'acao' && v) && !(a.kind === 'fii' && f) && a.kind !== 'etf') main += riskCard;   // no fundamentals: price and risk only

    // ---- position
    const posCard = mine
      ? `<section class="card pad stack sec o" style="order:3"><p class="kicker">Sua posição</p>
          ${mine.q > 0 ? stats([['Quantidade', fmt.int(mine.q)], ['Valor', fmt.brl(amount, 0)], mine.pm ? ['Resultado', `<span class="${ui.dir(a.price - mine.pm)}">${fmt.spct(a.price / mine.pm - 1)}</span>`] : ['Preço médio', '—']]) : '<p class="how">Na carteira, sem quantidade: entra com peso igual aos demais ativos.</p>'}
          <button type="button" class="btn ghost sm wide" data-edit>${ui.icon('pencil')}Editar posição</button></section>`
      : `<section class="card pad stack sec o desktop-only" style="order:3"><p class="kicker">Carteira</p><p class="how">Adicione para medir o risco junto com os seus outros ativos.</p>
          <button type="button" class="btn wide" data-add>${ui.icon('plus')}Adicionar à carteira</button></section>`;

    host.innerHTML = `<header class="topbar"><button class="icon-btn" data-back aria-label="Voltar">${ui.icon('back')}</button>
        <div class="tb-title"><b>${esc(a.ticker)}</b><span>${esc(a.name)}</span></div>
        <button class="icon-btn ${mine ? 'on' : ''}" data-toggle aria-label="${mine ? 'Remover da carteira' : 'Adicionar à carteira'}" aria-pressed="${!!mine}">${ui.icon(mine ? 'check' : 'plus')}</button></header>
      <div class="cols enter">
        <div class="main">
          <section class="quote o" style="order:1">
            <div class="idline">${ui.av(a.ticker, 'lg')}<div class="t"><b>${esc(a.name)}</b><div class="tags"><span class="tag accent">${RM.KIND[a.kind]}</span>${a.sector || a.segment ? `<span class="tag">${esc(a.sector || a.segment)}</span>` : ''}</div></div></div>
            <div class="value" id="q-price">${fmt.brl(a.price)}</div>
            <div class="sub"><span id="q-pill">${ui.pill(u.d1, 2, 'lg')}</span><span class="muted" id="q-when"></span></div>
            <div class="chart" id="pchart"></div>
            <div class="under"><div class="ranges" role="group" aria-label="Período">${ranges.map(([id]) => `<button type="button" data-range="${id}" aria-pressed="${id === range[0]}">${id}</button>`).join('')}</div></div>
            <p class="caption" id="p-story"></p>
            ${S.adjustmentStory(a.adjustments) ? `<p class="how" id="p-adjust">${esc(S.adjustmentStory(a.adjustments))}</p>` : ''}
            ${a.data_warning ? `<p class="warn">${esc(a.data_warning)} Indicadores e valuation ficam ocultos.</p>` : ''}
          </section>
          ${main}
        </div>
        <aside class="side">${posCard}${side}</aside>
      </div>`;

    // ---- behavior
    const dayText = ok(u.d1) ? `${fmt.sbrl(a.price - a.price / (1 + u.d1), 2)} no pregão de ${fmt.date(a.date)}` : `pregão de ${fmt.date(a.date)}`;
    const resetQuote = () => { $('#q-price').textContent = fmt.brl(a.price); $('#q-pill').innerHTML = ui.pill(u.d1, 2, 'lg'); $('#q-when').textContent = dayText; };
    const drawPrice = () => {
      const n = Math.min(range[1], hist.d.length - 1);
      const dates = hist.d.slice(-n - 1), closes = hist.c.slice(-n - 1);
      $('#p-story').textContent = S.priceStory(dates, closes, n < range[1] ? null : range[2]);
      charts.price($('#pchart'), { dates, closes,
        onScrub: (i) => { $('#q-price').textContent = fmt.brl(closes[i]); $('#q-pill').innerHTML = ui.pill(closes[i] / closes[0] - 1, 2, 'lg'); $('#q-when').textContent = `em ${fmt.date(dates[i])}, desde ${fmt.date(dates[0])}`; },
        onLeave: resetQuote });
    };
    const draw = () => { drawPrice(); draws.forEach((fn) => fn()); };
    resetQuote();
    draw();
    RM.onResize = draw;
    $('.ranges', host).addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-range]');
      if (!b) return;
      range = ranges.find(([id]) => id === b.dataset.range);
      $$('.ranges button', host).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      drawPrice();
    });
    const rerender = () => keepScroll(() => views.asset(t));
    const add = () => {
      RM.store.add(t);
      ui.toast(`${t} adicionada à carteira`, { action: 'Informar quantidade', onAction: () => views.positionSheet(t, rerender) });
      rerender();
    };
    const toggle = () => {
      if (!RM.store.has(t)) { add(); return; }
      const gone = RM.store.remove(t);
      ui.toast(`${t} removida da carteira`, { action: 'Desfazer', onAction: () => { RM.store.restore(gone); rerender(); } });
      rerender();
    };
    host.onclick = (ev) => {
      if (ev.target.closest('[data-toggle]')) toggle();
      else if (ev.target.closest('[data-add]')) add();
      else if (ev.target.closest('[data-edit]')) views.positionSheet(t, rerender);
    };
    const cta = $('#cta-root');
    cta.innerHTML = mine
      ? `<div class="cta-bar"><div class="cta-info"><b>${mine.q > 0 ? fmt.brl(amount, 0) : 'Na carteira'}</b><span>${mine.q > 0 ? `${fmt.int(mine.q)} ${mine.q === 1 ? 'unidade' : 'unidades'} de ${esc(t)}` : 'sem quantidade informada'}</span></div><button type="button" class="btn ghost" data-edit>${ui.icon('pencil')}Editar</button></div>`
      : `<div class="cta-bar"><div class="cta-info"><b>${fmt.brl(a.price)}</b><span>${esc(t)} · ${fmt.spct(u.d1, 2)} no dia</span></div><button type="button" class="btn" data-add>${ui.icon('plus')}Adicionar à carteira</button></div>`;
    cta.onclick = (ev) => { if (ev.target.closest('[data-add]')) add(); else if (ev.target.closest('[data-edit]')) views.positionSheet(t, rerender); };
  };

  // ------------------------------------------------------------ Carteira
  views.portfolio = async () => {
    const U = RM.U, m = U.meta.macro, host = el();
    const head = `<header class="topbar"><h1>Carteira</h1><button type="button" class="btn sm" data-addmany>${ui.icon('plus')}Adicionar</button></header>`;
    if (!host.dataset.pf) host.innerHTML = `${head}${ui.skeleton(120)}<div style="height:14px"></div>${ui.skeleton(260)}`;
    const { list, assets } = await RM.data.positions();
    const rerender = () => keepScroll(views.portfolio);
    const addSheet = () => {
      let changed = false;
      ui.sheet({ title: 'Adicionar ativos', sub: 'Toque em + para incluir. A quantidade é opcional.',
        mount: (body) => {
          const s = ui.search({ placeholder: 'Ticker ou nome', add: true, inline: true, suggest: U.items.slice(0, 8) });
          body.append(s);
          s.addEventListener('changed', () => { changed = true; });
          setTimeout(() => s.input.focus({ preventScroll: true }), 60);
        },
        onClose: () => { if (changed) rerender(); } });
    };
    host.onclick = (ev) => {
      const edit = ev.target.closest('[data-edit]');
      if (ev.target.closest('[data-addmany]')) addSheet();
      else if (edit) views.positionSheet(edit.dataset.edit, rerender);
    };

    if (!assets.length) {
      delete host.dataset.pf;
      const top = ['PETR4', 'VALE3', 'ITUB4', 'BBAS3', 'WEGE3', 'MXRF11', 'HGLG11', 'BOVA11', 'IVVB11'].filter((t) => U.byT.has(t));
      host.innerHTML = `<header class="topbar"><h1>Carteira</h1></header>
        <div class="enter"><section class="card pf-empty" style="margin-top:8px">
          <div class="art"><svg viewBox="0 0 320 86" preserveAspectRatio="none" width="100%" height="86" aria-hidden="true"><path d="M0 66 40 58 80 62 120 44 160 50 200 30 240 36 280 18 320 22V86H0z" fill="var(--brand)" opacity="0.18"/><path d="M0 66 40 58 80 62 120 44 160 50 200 30 240 36 280 18 320 22" fill="none" stroke="var(--brand)" stroke-width="2.5" stroke-linejoin="round"/></svg></div>
          <h2>Sua carteira começa aqui</h2>
          <p class="muted">Adicione ações, FIIs e ETFs. O app compara o conjunto com o CDI e o Ibovespa e mede quanto ele oscila.</p>
          <button type="button" class="btn" data-addmany>${ui.icon('plus')}Adicionar ativos</button></section>
          <section class="sec"><p class="kicker" style="margin-bottom:10px">Ou comece por um dos mais negociados</p>
            <div class="chips" style="flex-wrap:wrap">${top.map((t) => `<button type="button" class="chip" data-quick="${t}">${ui.av(t, 'sm')}${t}</button>`).join('')}</div></section></div>`;
      $$('[data-quick]', host).forEach((b) => b.addEventListener('click', () => { RM.store.add(b.dataset.quick); ui.toast(`${b.dataset.quick} adicionada à carteira`); views.portfolio(); }));
      return;
    }

    const bench = await RM.data.bench();
    const pf = M.portfolio(list, assets, bench.history, m.cdi_12m);
    const tickers = assets.map((a) => a.ticker);
    const move = assets.reduce((s, a, i) => s + pf.w[i] * (U.byT.get(a.ticker)?.d1 || 0), 0);
    const ranges = pf.enough ? RANGES.filter(([, n]) => n <= 252 && pf.rp.length - 1 >= Math.min(n, 30)) : [];
    let range = ranges.find(([id]) => id === '1A') || ranges[ranges.length - 1];
    const kinds = assets.map((a) => a.kind);
    const mix = ['acao', 'fii', 'etf'].map((k, i) => ({ name: RM.KINDS[k], v: pf.w.reduce((s, x, j) => s + (kinds[j] === k ? x : 0), 0), color: `var(--c${i + 1})` })).filter((s) => s.v > 0.0005);

    const positions = assets.map((a, i) => {
      const x = list[i], d1 = U.byT.get(a.ticker)?.d1;
      const weight = `${fmt.pct(pf.w[i])} da carteira${x.q > 0 ? ` · ${fmt.int(x.q)} × ${fmt.brl(a.price)}` : ''}`;
      const result = x.q > 0 && x.pm ? `<p><span class="${ui.dir(a.price - x.pm)}">${fmt.sbrl(x.q * (a.price - x.pm))} (${fmt.spct(a.price / x.pm - 1)})</span> sobre o preço médio de ${fmt.brl(x.pm)}</p>` : '';
      return `<div class="pos">${ui.av(a.ticker)}
        <a class="id" href="#/a/${esc(a.ticker)}"><b>${esc(a.ticker)}</b><span>${esc(S.positionReading(a))}</span></a>
        <a class="px" href="#/a/${esc(a.ticker)}"><b>${x.q > 0 ? fmt.brl(x.q * a.price, 0) : fmt.brl(a.price)}</b>${ui.pill(d1)}</a>
        <button type="button" class="more" data-edit="${esc(a.ticker)}" aria-label="Editar ${esc(a.ticker)}">${ui.icon('more')}</button>
        <div class="meta"><div class="w"><i style="width:${(pf.w[i] * 100).toFixed(1)}%"></i></div><p>${weight}</p>${result}</div></div>`;
    }).join('');

    const risk = pf.enough ? `
      ${card(5, 'Quanto pode perder num dia', S.varStory(pf.var95, pf.total), `<div class="chart" id="pf-hist"></div>${key([['c2', '5% piores pregões'], ['c1', 'demais pregões']])}`,
        `Cada barra conta os pregões de 12 meses por faixa de variação da carteira. A maior queda acumulada foi de ${fmt.pct(Math.abs(pf.mdd))}.`)}
      ${assets.length > 1 ? card(6, 'O que anda junto', S.pairStory(tickers, pf.C, pf.w), charts.heatmap(tickers, pf.C), 'Correlação das variações diárias: +1 anda igual, 0 não tem relação, −1 anda ao contrário.') : ''}` : '';
    const sideRisk = pf.enough ? `
      ${assets.length > 1 ? card(4, 'Diversificação', S.diversificationStory(pf.vol, pf.weightedVol), charts.hbars([{ label: 'Carteira', v: pf.vol, text: fmt.pct(pf.vol), main: true }, { label: 'Média ponderada dos ativos', v: pf.weightedVol, text: fmt.pct(pf.weightedVol) }]),
        'Volatilidade anual. A diferença existe porque os ativos não caem juntos.') : ''}
      ${card(7, 'Risco em 12 meses', '', stats([['Volatilidade anual', fmt.pct(pf.vol)], ['Beta', fmt.num(pf.beta)], ['Sharpe', fmt.num(pf.sharpe)], ['Maior queda', fmt.pct(Math.abs(pf.mdd))]], '1fr 1fr'), esc(S.betaStory(pf.beta, 'a carteira') || ''))}` : '';

    host.dataset.pf = '1';
    host.innerHTML = `${head}
      <div class="cols enter">
        <div class="main">
          <section class="pf-top o" style="order:1">
            <p class="kicker">${pf.total ? 'Valor da carteira' : 'Carteira com pesos iguais'}</p>
            <div class="value">${pf.total ? fmt.brl(pf.total, 0) : `${assets.length} ${assets.length === 1 ? 'ativo' : 'ativos'}`}</div>
            <div class="quote"><div class="sub">${ui.pill(move, 2, 'lg')}<span class="muted">${pf.total ? `${fmt.sbrl(pf.total - pf.total / (1 + move))} no último pregão` : 'no último pregão'}</span></div></div>
            ${pf.cost ? `<p class="caption">${esc(S.pnlStory(pf.total, pf.cost))}</p>` : ''}
            ${pf.enough ? `<div class="chart" id="pf-chart"></div>
              <div class="ranges" role="group" aria-label="Período">${ranges.map(([id]) => `<button type="button" data-range="${id}" aria-pressed="${id === range[0]}">${id}</button>`).join('')}</div>
              <div id="pf-key"></div><p class="caption" id="pf-story"></p>`
              : '<p class="caption">O histórico em comum dos ativos ainda é curto para comparar e medir o risco (mínimo de 60 pregões).</p>'}
            ${pf.total ? '' : '<p class="caption">Informe as quantidades para ver o valor e pesar cada ativo pelo que ele representa.</p>'}
          </section>
          <section class="sec o" style="order:3">${ui.secHead(`Posições · ${assets.length}`)}<div class="card">${positions}</div></section>
          ${risk}
        </div>
        <aside class="side">
          ${card(2, 'Alocação', S.allocationStory(tickers, pf.w, kinds), `<div class="donut-wrap"><div id="pf-donut"></div><ul class="legend-list">${mix.map((s) => `<li><i style="background:${s.color}"></i><span>${s.name}</span><b>${fmt.pct(s.v, 0)}</b></li>`).join('')}</ul></div>`)}
          ${sideRisk}
        </aside>
      </div>`;

    const drawCompare = () => {
      if (!pf.enough) return;
      const k = Math.min(range[1], pf.rp.length - 1);
      const d = pf.dates.slice(-(k + 1));
      const series = [{ name: 'Carteira', cls: '', values: M.cumulative(pf.rp.slice(-k)) },
        { name: 'Ibovespa', cls: 's2', values: d.map((x) => bench.ibovAt.get(x) / bench.ibovAt.get(d[0]) - 1) },
        { name: 'CDI', cls: 'ref', values: d.map((x) => bench.cdiAt.get(x) / bench.cdiAt.get(d[0]) - 1) }];
      charts.compare($('#pf-chart'), { dates: d, series });
      const last = series.map((s) => s.values[s.values.length - 1]);
      $('#pf-key').innerHTML = key([['c1', 'Carteira', fmt.spct(last[0])], ['c2', 'Ibovespa', fmt.spct(last[1])], ['ref', 'CDI', fmt.spct(last[2])]]);
      $('#pf-story').textContent = S.performanceStory(last[0], last[2], last[1], range[3]);
    };
    const draw = () => {
      drawCompare();
      charts.donut($('#pf-donut'), mix, { top: String(assets.length), bottom: assets.length === 1 ? 'ativo' : 'ativos' });
      const h = $('#pf-hist');
      if (h) charts.histogram(h, pf.rp, pf.var95);
    };
    draw();
    RM.onResize = draw;
    const rg = $('.ranges', host);
    if (rg) rg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-range]');
      if (!b) return;
      range = ranges.find(([id]) => id === b.dataset.range);
      $$('.ranges button', host).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      drawCompare();
    });
  };
})();
