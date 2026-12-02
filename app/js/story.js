// Sentences generated from the data. Every headline and section title in the app comes from here,
// so no screen carries a hand-written number. Pure functions: tested in tests/story.test.js.
'use strict';

(function (root) {
  const nf = (d) => new Intl.NumberFormat('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const n = (v, d = 2) => nf(d).format(v);
  const pct = (v, d = 0) => nf(d).format(Math.abs(v) * 100) + '%';
  const brl = (v, d = 2) => 'R$ ' + nf(d).format(v);
  const big = (v) => {
    const a = Math.abs(v);
    if (a >= 1e9) return 'R$ ' + nf(1).format(a / 1e9) + ' bi';
    if (a >= 1e6) return 'R$ ' + nf(1).format(a / 1e6) + ' mi';
    if (a >= 1e3) return 'R$ ' + nf(0).format(a / 1e3) + ' mil';
    return 'R$ ' + nf(0).format(a);
  };
  const date = (d) => { const s = String(d).replace(/-/g, ''); return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`; };
  const has = (v) => v != null && isFinite(v);
  const IN_LINE = 0.03;                       // within 3% of the model counts as "at" the fair price
  const side = (d) => (d < 0 ? 'abaixo' : 'acima');
  const moved = (v) => (v > 0 ? 'subiu' : 'caiu');
  const Moved = (v) => (v > 0 ? 'Subiu' : 'Caiu');
  const pl = (k, one, many) => (k === 1 ? one : many);
  const list = (parts) => (parts.length <= 1 ? parts.join('') : parts.slice(0, -1).join(', ') + ' e ' + parts[parts.length - 1]);

  // ---------------------------------------------------------------- asset: headline

  function gap(price, fair) { return has(fair) && fair > 0 ? price / fair - 1 : null; }

  function stockHeadline(a) {
    const v = a.valuation;
    if (!v) return `${a.ticker} está sem indicadores: os dados da CVM para a empresa são inconsistentes.`;
    const g = gap(a.price, v.graham), b = gap(a.price, v.bazin);
    const part = (d, name, first) => (Math.abs(d) < IN_LINE
      ? `em linha com o preço justo de ${name}`
      : `${pct(d)} ${side(d)} ${first ? 'do preço justo de' : 'do de'} ${name}`);
    if (has(g) && has(b)) {
      const [x, y] = Math.abs(b) <= Math.abs(g) ? [[b, 'Bazin'], [g, 'Graham']] : [[g, 'Graham'], [b, 'Bazin']];
      const second = Math.abs(y[0]) < IN_LINE ? part(y[0], y[1], true) : part(y[0], y[1], Math.abs(x[0]) < IN_LINE);
      return `${a.ticker} negocia ${part(x[0], x[1], true)} e ${second}.`;
    }
    if (has(g)) return `${a.ticker} negocia ${part(g, 'Graham', true)}.`;
    if (has(b)) return `${a.ticker} negocia ${part(b, 'Bazin', true)}.`;
    const why = v.eps <= 0 ? 'teve prejuízo nos últimos 12 meses' : 'tem patrimônio negativo';
    return `${a.ticker} não tem preço justo pelos modelos: a empresa ${why} e não pagou proventos.`;
  }

  function fiiHeadline(a) {
    const f = a.fii;
    if (!f || !has(f.pvp)) return `${a.ticker} não tem informe mensal na CVM para comparar com a cotação.`;
    const d = f.pvp - 1;
    const first = Math.abs(d) < IN_LINE ? `${a.ticker} negocia em linha com o valor patrimonial` : `${a.ticker} negocia ${pct(d)} ${side(d)} do valor patrimonial`;
    return has(f.dy_12m) ? `${first} e distribuiu ${pct(f.dy_12m, 1)} em 12 meses.` : `${first}.`;
  }

  function etfHeadline(a, macro) {
    const r = a.returns && a.returns.r12m;
    if (!has(r)) return `${a.ticker} tem menos de 12 meses de negociação.`;
    return `${a.ticker} ${moved(r)} ${pct(r, 1)} em 12 meses, contra ${pct(macro.cdi_12m, 1)} do CDI.`;
  }

  function headline(a, macro) {
    return a.kind === 'acao' ? stockHeadline(a) : a.kind === 'fii' ? fiiHeadline(a) : etfHeadline(a, macro);
  }

  // ---------------------------------------------------------------- asset: sections

  // Only the events a holder would notice are named (a price that changed by a quarter or more); small share
  // bonuses are adjusted in silence. The ratio is stated only when the pipeline matched it to a usual one
  // (1:2 ... 1000:1): an odd factor is an estimate from the opening price, not the company's decision.
  const USUAL = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250, 300, 400, 500, 1000];
  function adjustmentStory(events) {
    const size = (e) => (e.f < 1 ? 1 / e.f : e.f);
    const seen = (events || []).filter((e) => size(e) >= 1.25);
    if (!seen.length) return '';
    const name = (e) => {
      const k = size(e), whole = Math.round(k);
      const exact = USUAL.includes(whole) && Math.abs(k - whole) < 0.001 * k;
      if (e.kind === 'spinoff') return `pela cisão de ${date(e.d)}`;
      if (e.f > 1) return exact ? `pelo grupamento de ${whole} para 1 em ${date(e.d)}` : `pelo grupamento de ${date(e.d)}`;
      if (exact) return `pelo desdobramento de 1 para ${whole} em ${date(e.d)}`;
      return k < 1.8 ? `pela bonificação de ${date(e.d)}` : `pelo desdobramento de ${date(e.d)}`;
    };
    return `Preços anteriores ajustados ${list(seen.map(name))}.`;
  }

  function priceStory(dates, closes, span) {
    const first = closes[0], last = closes[closes.length - 1];
    const r = last / first - 1;
    let peak = -Infinity, at = 0;
    closes.forEach((c, i) => { if (c > peak) { peak = c; at = i; } });
    const off = last / peak - 1;
    const when = span || (closes.length >= 250 ? 'em 12 meses' : `desde ${date(dates[0])}`);
    const head = Math.abs(r) < 0.005 ? `Ficou estável ${when}` : `${Moved(r)} ${pct(r, 1)} ${when}`;
    if (off > -0.01) return `${head} e está no maior preço do período.`;
    return `${head} e está ${pct(off)} abaixo do pico de ${brl(peak)}, em ${date(dates[at])}.`;
  }

  function multiplesStory(v) {
    if (!has(v.pe) && !has(v.pb)) return 'Sem lucro e sem patrimônio positivo: a cotação não tem base de comparação.';
    const pb = has(v.pb) ? `${n(v.pb)} ${v.pb < 1.995 ? 'vez' : 'vezes'} o patrimônio` : null;
    if (!has(v.pe)) return `Sem lucro em 12 meses, sobra o patrimônio: a cotação equivale a ${pb}.`;
    const pe = `${n(v.pe, 1)} ${v.pe < 1.95 ? 'ano' : 'anos'} de lucro`;
    return pb ? `A cotação equivale a ${pe} e a ${pb}.` : `A cotação equivale a ${pe}.`;
  }

  function yieldStory(v, price, macro, unit = 'ação') {
    if (!has(v.dps) || v.dps <= 0) return 'Não pagou proventos nos últimos 12 meses.';
    return `Pagou ${brl(v.dps)} por ${unit} em 12 meses: ${pct(v.dps / price, 1)} da cotação, contra ${pct(macro.cdi_12m, 1)} do CDI.`;
  }

  function fiiYieldStory(f, price, macro) {
    if (!has(f.dy_12m)) return 'Menos de 12 informes mensais: sem rendimento anual para comparar.';
    return `Distribuiu ${brl(f.dy_12m * price)} por cota em 12 meses: ${pct(f.dy_12m, 1)} da cotação, contra ${pct(macro.cdi_12m, 1)} do CDI.`;
  }

  function fiiMonthlyStory(dist) {
    const k = dist.length;
    if (k < 2) return null;
    const paid = dist.filter((m) => m.v > 0).length;
    const last = `no último informe, ${brl(dist[k - 1].v)} por cota`;
    if (paid === k) return `Distribuiu rendimento em todos os últimos ${k} meses; ${last}.`;
    return `Distribuiu rendimento em ${paid} dos últimos ${k} meses; ${last}.`;
  }

  function qualityStory(v, fu) {
    if (fu.profit_ltm <= 0) return `Teve prejuízo de ${big(fu.profit_ltm)} nos últimos 12 meses.`;
    const roe = has(v.roe) ? `${brl(v.roe * 100)} para cada R$ 100 de patrimônio` : null;
    const margin = has(v.margin) && v.margin > 0 && v.margin < 1 ? `${brl(v.margin * 100)} de cada R$ 100 de receita` : null;
    if (roe && margin) return `Lucrou ${roe} e ficou com ${margin}.`;
    if (roe) return `Lucrou ${roe}.`;
    return `Lucrou ${big(fu.profit_ltm)} nos últimos 12 meses.`;
  }

  function historyStory(annual) {
    const k = annual.length;
    if (k < 2) return null;
    const losses = annual.filter((y) => y.profit <= 0);
    const last = annual[k - 1];
    if (!losses.length) return `Lucrou em todos os últimos ${k} anos; em ${last.y}, ${big(last.profit)}.`;
    if (losses.length === k) return `Teve prejuízo em todos os últimos ${k} anos.`;
    return `Teve prejuízo em ${losses.length} dos últimos ${k} anos: ${list(losses.map((y) => y.y))}.`;
  }

  function payoutHistoryStory(annual) {
    const k = annual.length;
    if (k < 2) return null;
    const paid = annual.filter((y) => y.paid > 0);
    const last = annual[k - 1];
    if (!paid.length) return `Não pagou proventos nos últimos ${k} anos.`;
    if (paid.length === k) return `Pagou proventos em todos os últimos ${k} anos; em ${last.y}, ${big(last.paid)}.`;
    return `Pagou proventos em ${paid.length} dos últimos ${k} anos.`;
  }

  function debtStory(fu) {
    if (!has(fu.net_debt)) return null;
    if (fu.net_debt <= 0) return `Tem mais caixa do que dívida: sobram ${big(fu.net_debt)}.`;
    if (has(fu.ebit_ltm) && fu.ebit_ltm > 0) {
      const years = fu.net_debt / fu.ebit_ltm;
      return `A dívida líquida de ${big(fu.net_debt)} equivale a ${n(years, 1)} ${years < 1.95 ? 'ano' : 'anos'} de lucro operacional.`;
    }
    return `Deve ${big(fu.net_debt)} líquidos e não teve lucro operacional nos últimos 12 meses.`;
  }

  function riskStory(r, amount) {
    const loss = has(amount) ? `${brl(-r.var95 * amount, 0)} (${pct(r.var95, 1)})` : pct(r.var95, 1);
    return `Em 1 de cada 20 pregões, a queda no dia passou de ${loss}.`;
  }

  function betaStory(beta, who = 'o ativo') {
    if (!has(beta)) return null;
    if (beta < 0) return `Costuma andar na direção contrária do Ibovespa (beta ${n(beta)}).`;
    return `Para cada 1% de variação do Ibovespa, ${who} varia ${n(Math.abs(beta))}%.`;
  }

  function peersStory(a, sector, peers) {
    const pes = peers.map((p) => p.pe).filter(has).sort((x, y) => x - y);
    const count = peers.length;
    const pe = a.valuation && a.valuation.pe;
    if (!has(pe) || pes.length < 3) return `${count} ${pl(count, 'outra empresa', 'outras empresas')} de ${sector} para comparar.`;
    const med = pes.length % 2 ? pes[(pes.length - 1) / 2] : (pes[pes.length / 2 - 1] + pes[pes.length / 2]) / 2;
    const d = pe / med - 1;
    const where = Math.abs(d) < 0.05 ? 'em linha com a mediana' : `${side(d)} da mediana`;
    return `P/L de ${n(pe, 1)}, ${where} de ${n(med, 1)} entre ${pes.length} empresas de ${sector}.`;
  }

  // Objective, fixed criteria. Not a recommendation: each line is a yes/no fact about the numbers.
  function criteria(a, liquidity) {
    const v = a.valuation, fu = a.fundamentals, annual = a.annual || [];
    if (!v || !fu) return [];
    const k = annual.length;
    const out = [];
    if (k >= 3) {
      const losses = annual.filter((y) => y.profit <= 0).map((y) => y.y);
      out.push({ label: `Lucro em todos os últimos ${k} anos`, pass: !losses.length, detail: losses.length ? `prejuízo em ${list(losses)}` : '' });
      const unpaid = annual.filter((y) => !(y.paid > 0)).map((y) => y.y);
      out.push({ label: `Proventos pagos em todos os últimos ${k} anos`, pass: !unpaid.length, detail: unpaid.length ? `sem pagamento em ${list(unpaid)}` : '' });
      const avg = annual.reduce((s, y) => s + y.profit, 0) / k;
      out.push({ label: `Lucro de 12 meses acima da média de ${k} anos`, pass: fu.profit_ltm > avg, detail: `${big(fu.profit_ltm)} contra ${avg < 0 ? 'prejuízo médio de ' : ''}${big(avg)}` });
    }
    out.push({ label: 'ROE acima de 10%', pass: has(v.roe) && v.roe > 0.10, detail: has(v.roe) ? pct(v.roe, 1) : 'patrimônio negativo' });
    if (has(fu.net_debt) && has(fu.equity)) {
      out.push({ label: 'Dívida líquida menor que o patrimônio', pass: fu.net_debt < fu.equity,
        detail: fu.net_debt <= 0 ? 'mais caixa do que dívida' : `${big(fu.net_debt)} contra ${big(fu.equity)}` });
    }
    out.push({ label: 'Mais de R$ 2 milhões negociados por dia', pass: liquidity > 2e6, detail: `${big(liquidity)} por dia` });
    const g = gap(a.price, v.graham), b = gap(a.price, v.bazin);
    out.push({ label: 'Cotação abaixo do preço justo de Graham', pass: has(g) && g < 0, detail: has(g) ? `${pct(g)} ${side(g)}` : 'sem lucro ou patrimônio positivo' });
    out.push({ label: 'Cotação abaixo do preço justo de Bazin', pass: has(b) && b < 0, detail: has(b) ? `${pct(b)} ${side(b)}` : 'sem proventos em 12 meses' });
    return out;
  }

  function criteriaHeadline(items) {
    const yes = items.filter((c) => c.pass).length;
    return `Atende ${yes} de ${items.length} critérios objetivos.`;
  }

  // ---------------------------------------------------------------- portfolio

  function portfolioHeadline(count, total, dayMove) {
    const day = Math.abs(dayMove) < 0.00005 ? 'ficou estável no último pregão' : `${moved(dayMove)} ${pct(dayMove, 2)} no último pregão`;
    if (has(total)) return `A carteira vale ${brl(total, 0)} e ${day}.`;
    return `Carteira de ${count} ${pl(count, 'ativo', 'ativos')} com pesos iguais: ${day}.`;
  }

  function performanceStory(ret, cdi, ibov, span = 'Em 12 meses') {
    const mine = `${ret >= 0 ? 'rendeu' : 'perdeu'} ${pct(ret, 1)}`;
    const bolsa = !has(ibov) ? '' : ibov >= 0 ? ` e ${pct(ibov, 1)} do Ibovespa` : ` e queda de ${pct(ibov, 1)} do Ibovespa`;
    return `${span}, a carteira ${mine} em preço, contra ${pct(cdi, 1)} do CDI${bolsa}.`;
  }

  function pnlStory(value, cost) {
    const d = value - cost;
    if (Math.abs(d) < 0.5) return 'A carteira está no preço médio de compra.';
    return `Sobre o preço médio, a carteira acumula ${d > 0 ? 'ganho' : 'perda'} de ${brl(Math.abs(d), 0)} (${pct(d / cost, 1)}).`;
  }

  function allocationStory(tickers, w, kinds) {
    let top = 0;
    w.forEach((x, i) => { if (x > w[top]) top = i; });
    const head = tickers.length === 1 ? `${tickers[0]} é o único ativo da carteira.` : `${tickers[top]} é a maior posição, com ${pct(w[top])} da carteira.`;
    const names = { acao: 'Ações', fii: 'FIIs', etf: 'ETFs' };
    const mix = ['acao', 'fii', 'etf'].map((k) => [k, w.reduce((s, x, i) => s + (kinds[i] === k ? x : 0), 0)]).filter(([, s]) => s > 0.0005);
    if (mix.length < 2) return head;
    const parts = mix.map(([k, s], i) => (i ? `${names[k]} ${pct(s)}` : `${names[k]} somam ${pct(s)}`));
    return `${head} ${list(parts)}.`;
  }

  function varStory(var95, total) {
    if (has(total)) return `Em 1 de cada 20 pregões, a perda no dia passou de ${brl(-var95 * total, 0)} (${pct(var95, 1)} da carteira).`;
    return `Em 1 de cada 20 pregões, a perda no dia passou de ${pct(var95, 1)} da carteira.`;
  }

  function diversificationStory(vol, weightedVol) {
    const cut = (weightedVol - vol) * 100;
    if (cut < 0.5) return `A carteira oscila ${pct(vol, 1)} ao ano, o mesmo que a média dos ativos: a diversificação não reduz o risco.`;
    return `Juntos, os ativos oscilam ${pct(vol, 1)} ao ano: ${n(cut, 1)} ${cut < 1.95 ? 'ponto' : 'pontos'} a menos que a média deles.`;
  }

  function pairStory(tickers, C, w) {
    let best = null;
    for (let i = 0; i < tickers.length; i++) for (let j = i + 1; j < tickers.length; j++) {
      if (has(C[i][j]) && (!best || C[i][j] > best.c)) best = { i, j, c: C[i][j] };
    }
    if (!best) return null;
    const pair = `${tickers[best.i]} e ${tickers[best.j]}`;
    if (best.c >= 0.7) return `${pair} andam juntos (correlação ${n(best.c)}) e somam ${pct(w[best.i] + w[best.j])} da carteira.`;
    return `Nenhum par anda junto: a maior correlação é ${n(best.c)}, entre ${pair}.`;
  }

  function cdiStory(ann, cdi) {
    const d = ann - cdi;
    const verb = Math.abs(d) < 0.005 ? 'empatou com os' : d > 0 ? 'ficou acima dos' : 'ficou abaixo dos';
    return `Em 12 meses, a carteira ${ann >= 0 ? 'rendeu' : 'perdeu'} ${pct(ann, 1)} em preço e ${verb} ${pct(cdi, 1)} do CDI.`;
  }

  function positionReading(a) {
    if (a.kind === 'acao') {
      const v = a.valuation;
      if (!v) return 'Dados inconsistentes na CVM';
      const parts = [['Graham', gap(a.price, v.graham)], ['Bazin', gap(a.price, v.bazin)]].filter(([, d]) => has(d))
        .map(([name, d]) => (Math.abs(d) < IN_LINE ? `no preço de ${name}` : `${pct(d)} ${side(d)} de ${name}`));
      return parts.length ? parts.join(' · ') : 'Sem preço justo pelos modelos';
    }
    if (a.kind === 'fii') {
      const f = a.fii;
      if (!f || !has(f.pvp)) return 'Sem informe mensal';
      const d = f.pvp - 1;
      return `${Math.abs(d) < IN_LINE ? 'No valor patrimonial' : `${pct(d)} ${side(d)} do valor patrimonial`}${has(f.dy_12m) ? ` · rende ${pct(f.dy_12m, 1)}` : ''}`;
    }
    const r = a.returns && a.returns.r12m;
    return has(r) ? `${Moved(r)} ${pct(r, 1)} em 12 meses` : 'Menos de 12 meses de negociação';
  }

  // ---------------------------------------------------------------- today and explore

  function marketHeadline(stocks) {
    const up = stocks.filter((i) => i.d1 > 0).length, down = stocks.filter((i) => i.d1 < 0).length;
    const [k, verb] = down >= up ? [down, pl(down, 'caiu', 'caíram')] : [up, pl(up, 'subiu', 'subiram')];
    return `${k} das ${stocks.length} ações ${verb} no último pregão.`;
  }

  function exploreHeadline(kind, items, macro) {
    const total = items.length;
    if (kind === 'acao') {
      const both = items.filter((i) => has(i.gr) && has(i.bz) && i.gr < 0 && i.bz < 0).length;
      const none = total - items.filter((i) => has(i.gr) || has(i.bz)).length;
      const tail = none ? `; ${none} não ${pl(none, 'tem', 'têm')} preço justo calculável` : '';
      return `Das ${total} ações, ${both} ${pl(both, 'negocia', 'negociam')} abaixo do preço justo nos dois modelos${tail}.`;
    }
    if (kind === 'fii') {
      const withNav = items.filter((i) => has(i.pb));
      const below = withNav.filter((i) => i.pb < 1).length;
      return `Dos ${withNav.length} FIIs com informe na CVM, ${below} ${pl(below, 'negocia', 'negociam')} abaixo do valor patrimonial.`;
    }
    const withYear = items.filter((i) => has(i.r12m));
    const beat = withYear.filter((i) => i.r12m > macro.cdi_12m).length;
    return `Dos ${withYear.length} ETFs com 12 meses de negociação, ${beat} ${pl(beat, 'superou', 'superaram')} os ${pct(macro.cdi_12m, 1)} do CDI.`;
  }

  // Typography: 'R$' never separates from its number, nor a number from its unit
  const nb = (s) => (typeof s !== 'string' ? s : s.replace(/R\$ /g, 'R$\u00a0')
    .replace(/(\d) (anos?|meses|mês|pregões|pregão|bi|mi|mil|vez|vezes|pontos?)(?![A-Za-zÀ-ÿ])/g, '$1\u00a0$2'));
  const wrap = (fn) => (...args) => {
    const out = fn(...args);
    return Array.isArray(out) ? out.map((c) => ({ ...c, label: nb(c.label), detail: nb(c.detail) })) : nb(out);
  };

  const raw = { headline, stockHeadline, fiiHeadline, etfHeadline, priceStory, adjustmentStory, multiplesStory, yieldStory, fiiYieldStory, fiiMonthlyStory, qualityStory,
    historyStory, payoutHistoryStory, debtStory, riskStory, betaStory, peersStory, criteria, criteriaHeadline,
    portfolioHeadline, performanceStory, pnlStory, allocationStory, varStory, diversificationStory, pairStory, cdiStory,
    positionReading, marketHeadline, exploreHeadline };
  const api = { gap };
  for (const [name, fn] of Object.entries(raw)) api[name] = wrap(fn);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Story = api;
})(typeof window !== 'undefined' ? window : globalThis);
