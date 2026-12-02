// Boot: navigation, routing, first-run welcome.
'use strict';

(function () {
  const { RM } = window;
  const { $, $$, fmt, ui, views } = RM;
  const view = $('#view');

  const NAV = [['inicio', '#/', 'Início', 'home'], ['carteira', '#/carteira', 'Carteira', 'pie'], ['explorar', '#/explorar', 'Explorar', 'search'], ['sobre', '#/sobre', 'Sobre', 'info']];
  $('#tabbar').innerHTML = NAV.slice(0, 3).map(([id, href, label, icon]) => `<a href="${href}" data-nav="${id}">${ui.icon(icon)}<span>${label}</span></a>`).join('');
  $('#rail-nav').innerHTML = NAV.map(([id, href, label, icon]) => `<a href="${href}" data-nav="${id}">${ui.icon(icon)}<span>${label}</span></a>`).join('');
  const setNav = (id) => $$('[data-nav]').forEach((a) => { if (a.dataset.nav === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });

  // ------------------------------------------------------------ history: back goes back, and lists remember their scroll
  const trail = [];
  const scrollOf = new Map();
  RM.back = (fallback = '#/') => { if (trail.length > 1) history.back(); else location.hash = fallback; };
  document.addEventListener('click', (e) => { if (e.target.closest('[data-back]')) RM.back(); });

  let resizeTimer = 0, lastWidth = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastWidth) return;               // phones fire resize when the address bar hides
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => RM.onResize && RM.onResize(), 140);
  });

  async function route() {
    const hash = location.hash || '#/';
    const prev = trail[trail.length - 1];
    if (prev) scrollOf.set(prev, window.scrollY);
    const isBack = trail.length > 1 && trail[trail.length - 2] === hash;
    if (isBack) trail.pop(); else if (prev !== hash) trail.push(hash);

    RM.onResize = null;
    view.onclick = null;
    $('#cta-root').innerHTML = '';
    $('#cta-root').onclick = null;
    $$('.scrim, .toast').forEach((x) => x.remove());
    document.body.style.overflow = '';

    try {
      const U = await RM.data.universe();
      const m = U.meta.macro;
      $('#sources').textContent = `Pregão de ${fmt.date(U.meta.price_date)} · Selic ${fmt.pct(m.selic, 2)} · CDI em 12 meses ${fmt.pct(m.cdi_12m)} · IPCA em 12 meses ${fmt.pct(m.ipca_12m)} · Tesouro IPCA+ ${m.ipca_plus_due.slice(0, 4)} a ${fmt.pct(m.ipca_plus, 2)} ao ano.`;
      $('#rail-foot').textContent = `Pregão de ${fmt.date(U.meta.price_date)}`;
    } catch {
      view.innerHTML = `<header class="topbar"><h1>Sem dados</h1></header><div class="card pad stack"><p class="muted">Não foi possível carregar os dados do pregão. Verifique a conexão e tente de novo.</p><button type="button" class="btn sm" style="justify-self:start" onclick="location.reload()">Tentar de novo</button></div>`;
      return;
    }

    const path = hash.replace(/^#/, '') || '/';
    let m;
    document.body.classList.toggle('no-tabs', /^\/a\//.test(path));
    if ((m = path.match(/^\/a\/([A-Za-z0-9]+)$/))) { setNav(''); await views.asset(m[1].toUpperCase()); }
    else if ((m = path.match(/^\/explorar(?:\/(acao|fii|etf))?(?:\/(\w+))?$/))) { setNav('explorar'); views.explore(m[1], m[2]); }
    else if (path === '/carteira') { setNav('carteira'); await views.portfolio(); }
    else if (path === '/sobre') { setNav('sobre'); views.about(); }
    else { setNav('inicio'); await views.home(); }

    window.scrollTo(0, isBack ? scrollOf.get(hash) || 0 : 0);
  }

  // ------------------------------------------------------------ first run
  function welcome() {
    if (RM.store.prefs().welcomed) return;
    const w = document.createElement('div');
    w.className = 'welcome';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-modal', 'true');
    w.setAttribute('aria-label', 'Boas-vindas');
    w.innerHTML = `<div class="inner">${RM.MARK}
      <h1>Ações, FIIs e ETFs da B3, lidos em frases.</h1>
      <ul>
        <li><span class="ic">${ui.icon('target')}</span><div><b>Cara ou barata</b><span>A cotação comparada ao preço justo de dois modelos, com a conta à vista.</span></div></li>
        <li><span class="ic">${ui.icon('pie')}</span><div><b>A sua carteira, medida</b><span>Retorno contra o CDI e o Ibovespa, perda possível num dia e o que anda junto.</span></div></li>
        <li><span class="ic">${ui.icon('shield')}</span><div><b>Só no seu aparelho</b><span>Sem conta e sem servidor. Os dados vêm de fontes públicas: CVM, B3, Banco Central e Tesouro.</span></div></li>
      </ul>
      <button type="button" class="btn wide" id="w-go">Começar</button>
      <p class="fine">Indicadores e modelos de premissa fixa. Não é recomendação de investimento.</p></div>`;
    $('#overlay-root').append(w);
    $('#w-go', w).addEventListener('click', () => { RM.store.setPref('welcomed', true); w.remove(); });
    w.tabIndex = -1;
    w.focus({ preventScroll: true });
  }

  RM.applyTheme();
  window.addEventListener('hashchange', route);
  route().then(welcome);
})();
