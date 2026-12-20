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
    // Calendario para elegir la fecha (no se escribe). Se monta en un <div> y se usa como un campo:
    // el.value = 'YYYY-MM-DD' o '' (cualquier día); avisa con un evento 'change'.
    llenarFechas: (el, valor) => {
      const hoy = window.Z.hoyMiami();
      const MAX_DIAS = 180;
      const [hy, hm, hd] = hoy.split('-').map(Number);
      const limite = new Date(Date.UTC(hy, hm - 1, hd + MAX_DIAS)).toISOString().slice(0, 10);
      if(!el._cal){
        el._cal = { valor: '', mes: null, abierto: false };
        Object.defineProperty(el, 'value', { get(){ return el._cal.valor; }, set(v){ el._cal.valor = (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && v >= hoy && v <= limite) ? v : ''; dibujar(); }, configurable: true });
        el.classList.add('cal');
        el.addEventListener('click', (e) => {
          const b = e.target.closest('button'); if(!b) return;
          e.preventDefault();
          if(b.dataset.acc === 'abrir'){ el._cal.abierto = !el._cal.abierto; if(el._cal.abierto){ const v = el._cal.valor || hoy; el._cal.mes = v.slice(0, 7); } dibujar(); if(el._cal.abierto){ const f = el.querySelector('.cal-dia.sel, .cal-dia.hoy'); if(f) f.focus(); } }
          else if(b.dataset.acc === 'mes'){ const [y, m] = el._cal.mes.split('-').map(Number); el._cal.mes = new Date(Date.UTC(y, m - 1 + Number(b.dataset.d), 1)).toISOString().slice(0, 7); dibujar(); }
          else if(b.dataset.dia !== undefined){ elegir(b.dataset.dia); }
        });
        el.addEventListener('keydown', (e) => { if(e.key === 'Escape' && el._cal.abierto){ el._cal.abierto = false; dibujar(); el.querySelector('.cal-btn').focus(); } });
        document.addEventListener('click', (e) => { if(el._cal.abierto && !e.composedPath().includes(el)){ el._cal.abierto = false; dibujar(); } });
      }
      function elegir(v){
        el._cal.valor = v; el._cal.abierto = false; dibujar();
        el.querySelector('.cal-btn').focus();
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      function dibujar(){
        const c = el._cal, loc = lang === 'en' ? 'en-US' : 'es-US';
        const fmt = (iso, o) => new Date(iso + 'T12:00:00Z').toLocaleDateString(loc, Object.assign({ timeZone: 'UTC' }, o));
        const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
        let txt = lang === 'en' ? 'Pick a date' : 'Elegir fecha';
        if(c.valor){
          const base = cap(fmt(c.valor, { weekday: 'short', day: 'numeric', month: 'short' }));
          const man = new Date(Date.UTC(hy, hm - 1, hd + 1)).toISOString().slice(0, 10);
          txt = c.valor === hoy ? (lang === 'en' ? 'Today · ' : 'Hoy · ') + base : c.valor === man ? (lang === 'en' ? 'Tomorrow · ' : 'Mañana · ') + base : base;
        }
        let html = `<button type="button" class="cal-btn" data-acc="abrir" aria-haspopup="dialog" aria-expanded="${c.abierto}"><span>${esc(txt)}</span><span class="cal-ico"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg></span></button>`;
        if(c.abierto){
          const [y, m] = c.mes.split('-').map(Number);
          const primero = new Date(Date.UTC(y, m - 1, 1)), dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
          const titulo = cap(primero.toLocaleDateString(loc, { timeZone: 'UTC', month: 'long', year: 'numeric' }));
          const semana = lang === 'en' ? ['Su','Mo','Tu','We','Th','Fr','Sa'] : ['Do','Lu','Ma','Mi','Ju','Vi','Sá'];
          const antes = c.mes <= hoy.slice(0, 7), despues = c.mes >= limite.slice(0, 7);
          html += `<div class="cal-pop" role="dialog" aria-label="${lang === 'en' ? 'Choose a date' : 'Elige una fecha'}">
            <div class="cal-cab"><button type="button" data-acc="mes" data-d="-1" ${antes ? 'disabled' : ''} aria-label="${lang === 'en' ? 'Previous month' : 'Mes anterior'}">‹</button><b>${esc(titulo)}</b><button type="button" data-acc="mes" data-d="1" ${despues ? 'disabled' : ''} aria-label="${lang === 'en' ? 'Next month' : 'Mes siguiente'}">›</button></div>
            <div class="cal-grid">${semana.map(d => `<span class="cal-sem">${d}</span>`).join('')}${'<span></span>'.repeat(primero.getUTCDay())}`;
          for(let d = 1; d <= dias; d++){
            const iso = `${c.mes}-${String(d).padStart(2, '0')}`;
            const off = iso < hoy || iso > limite;
            html += `<button type="button" class="cal-dia${iso === c.valor ? ' sel' : ''}${iso === hoy ? ' hoy' : ''}" data-dia="${iso}" ${off ? 'disabled' : ''} aria-label="${esc(fmt(iso, { weekday: 'long', day: 'numeric', month: 'long' }))}"${iso === c.valor ? ' aria-pressed="true"' : ''}>${d}</button>`;
          }
          html += `</div><button type="button" class="cal-cualquiera" data-dia="">${lang === 'en' ? 'Any day' : 'Cualquier día'}</button></div>`;
        }
        el.innerHTML = html;
        const pop = el.querySelector('.cal-pop');
        if(pop){ // que no se salga de la pantalla en el celular
          const r = pop.getBoundingClientRect(), ancho = document.documentElement.clientWidth;
          if(r.right > ancho - 8) pop.style.left = Math.max(8 - el.getBoundingClientRect().left, ancho - 8 - r.right) + 'px';
        }
      }
      if(valor !== undefined) el.value = valor; else dibujar();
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
