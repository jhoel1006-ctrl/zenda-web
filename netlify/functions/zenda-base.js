// zenda-base.js — menú, pie e idioma comunes a las páginas nuevas de Zenda.
// Idioma: todo elemento con data-es / data-en (y data-es-ph / data-en-ph para placeholders) se traduce
// cada vez que se cambia el idioma. Lo que se arma con JS debe usar Z.t() y volver a dibujarse en Z.alCambiarIdioma().
(function(){
  const CLAVE = 'zenda_lang';
  const oyentes = [];
  let lang = 'es';
  try{ const q = new URLSearchParams(location.search).get('lang'); lang = (q === 'en' || q === 'es') ? q : (localStorage.getItem(CLAVE) || 'es'); }catch(e){}
  if(lang !== 'en') lang = 'es';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const LOGO = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#00D4FF" stroke-width="1.7" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>';
  const LINKS = [
    ['yates', '/yates', 'Yates', 'Yachts'],
    ['carwash', '/carwash', 'Car Wash', 'Car Wash'],
    ['limpieza', '/limpieza', 'Limpieza', 'Cleaning'],
    ['negocios', '/para-negocios', 'Para negocios', 'For businesses']
  ];

  function menu(){
    const pag = document.body.dataset.pagina || '';
    const links = LINKS.map(l => `<a href="${l[1]}" data-es="${l[2]}" data-en="${l[3]}"${pag === l[0] ? ' class="activo" aria-current="page"' : ''}>${l[2]}</a>`).join('');
    return `<header class="z-nav"><div class="fila">
      <a class="z-logo" href="/" aria-label="Zenda">${LOGO}<span>ZENDA</span></a>
      <nav class="z-links" aria-label="Principal">${links}</nav>
      <div class="z-der">
        <div class="lang-toggle" role="group" aria-label="Idioma / Language"><button type="button" data-lang="es">ES</button><button type="button" data-lang="en">EN</button></div>
        <button class="z-menu-btn" type="button" aria-expanded="false" aria-controls="z-panel" aria-label="Menú">☰</button>
      </div></div>
      <nav class="z-panel" id="z-panel" aria-label="Menú móvil">${links}</nav></header>`;
  }
  function pie(){
    const a = (href, es, en) => `<a href="${href}" data-es="${es}" data-en="${en}">${es}</a>`;
    return `<footer class="z-pie"><div class="wrap cols">
      <div><a class="z-logo" href="/">${LOGO}<span>ZENDA</span></a><p style="margin-top:10px" data-es="Reservas de yates, car wash y limpieza en Miami." data-en="Yacht, car wash and cleaning bookings in Miami.">Reservas de yates, car wash y limpieza en Miami.</p><p style="margin-top:10px">© ${new Date().getFullYear()} Zenda · Miami, Florida</p></div>
      <div><h4 data-es="Reservar" data-en="Book">Reservar</h4>${a('/yates','Yates','Yachts')}${a('/carwash','Car Wash','Car Wash')}${a('/limpieza','Limpieza','Cleaning')}${a('/zonas','Zonas de cobertura','Service areas')}</div>
      <div><h4 data-es="Zenda" data-en="Zenda">Zenda</h4>${a('/para-negocios','Para negocios','For businesses')}${a('/nosotros','Nosotros','About us')}${a('/contacto','Contacto','Contact')}${a('/faq','Preguntas frecuentes','FAQ')}</div>
      <div><h4 data-es="Políticas" data-en="Policies">Políticas</h4>${a('/cancelaciones','Cancelaciones y reembolsos','Cancellations & refunds')}${a('/privacidad','Privacidad','Privacy')}${a('/terminos','Términos de uso','Terms of use')}</div>
    </div></footer>`;
  }

  function aplicar(){
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-es]').forEach(el => { const v = el.getAttribute('data-' + lang); if(v != null) el.textContent = v; });
    document.querySelectorAll('[data-es-ph]').forEach(el => { const v = el.getAttribute('data-' + lang + '-ph'); if(v != null) el.setAttribute('placeholder', v); });
    document.querySelectorAll('[data-es-aria]').forEach(el => { const v = el.getAttribute('data-' + lang + '-aria'); if(v != null) el.setAttribute('aria-label', v); });
    const tt = document.querySelector('title'); if(tt && tt.dataset[lang]) document.title = tt.dataset[lang];
    document.querySelectorAll('.lang-toggle button').forEach(b => { const on = b.dataset.lang === lang; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function cambiar(nuevo){
    if(nuevo !== 'es' && nuevo !== 'en' || nuevo === lang) return;
    lang = nuevo;
    try{ localStorage.setItem(CLAVE, lang); }catch(e){}
    aplicar();
    oyentes.forEach(fn => { try{ fn(lang); }catch(e){} });
  }

  // DATOS DE CONTACTO DE ZENDA: llena estos dos valores y aparecen en Contacto, Para negocios y el pie.
  const CONTACTO = { correo: '', whatsapp: '' };   // ej.: correo: 'hola@zendaapp.app', whatsapp: '13055551234'

  window.Z = {
    CONTACTO,
    get lang(){ return lang; },
    t: (es, en) => lang === 'en' ? en : es,
    esc,
    usd: (n) => '$' + Math.round(Number(n) || 0).toLocaleString('en-US'),
    alCambiarIdioma: (fn) => oyentes.push(fn),
    aplicar,
    // Fechas solo para seleccionar (no se escriben): hoy y los próximos días, en hora de Miami.
    opcionesFechas: (dias = 45) => {
      const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      const [y, m, d] = hoy.split('-').map(Number);
      const loc = lang === 'en' ? 'en-US' : 'es-US';
      const out = [];
      for(let i = 0; i < dias; i++){
        const f = new Date(Date.UTC(y, m - 1, d + i, 12));
        const iso = f.toISOString().slice(0, 10);
        let txt = f.toLocaleDateString(loc, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
        if(i === 0) txt = (lang === 'en' ? 'Today · ' : 'Hoy · ') + txt;
        if(i === 1) txt = (lang === 'en' ? 'Tomorrow · ' : 'Mañana · ') + txt;
        out.push({ value: iso, label: txt.charAt(0).toUpperCase() + txt.slice(1) });
      }
      return out;
    },
    llenarFechas: (select, valor) => {
      const v = valor !== undefined ? valor : select.value;
      const ops = window.Z.opcionesFechas();
      select.innerHTML = `<option value="">${lang === 'en' ? 'Any day' : 'Cualquier día'}</option>` + ops.map(o => `<option value="${o.value}">${o.label}</option>`).join('');
      select.value = ops.some(o => o.value === v) ? v : '';
    },
    hoyMiami: () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  };

  document.addEventListener('DOMContentLoaded', () => {
    const n = document.getElementById('z-nav'); if(n) n.outerHTML = menu();
    const p = document.getElementById('z-pie'); if(p) p.outerHTML = pie();
    document.querySelectorAll('.lang-toggle button').forEach(b => b.addEventListener('click', () => cambiar(b.dataset.lang)));
    const mb = document.querySelector('.z-menu-btn'), panel = document.getElementById('z-panel');
    if(mb && panel) mb.addEventListener('click', () => { const ab = panel.classList.toggle('abierto'); mb.setAttribute('aria-expanded', ab ? 'true' : 'false'); });
    aplicar();
  });
})();
