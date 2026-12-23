// zenda-oferta.js — ofertas en las páginas públicas (Yates, Car Wash, Limpieza, marketplace).
// Solo MUESTRA la oferta: el precio que se cobra lo calcula el servidor (create-booking).
(function () {
  var css = document.createElement('style');
  css.textContent =
    '.zo-badge{position:absolute;top:12px;left:12px;z-index:5;background:#00C2B5;color:#04121A;font-family:"Space Grotesk","Manrope",sans-serif;' +
    'font-weight:800;font-size:15px;padding:6px 11px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.35);letter-spacing:.3px;pointer-events:none}' +
    '.zo-badge.inline{position:static;display:inline-block;margin:0 0 8px;box-shadow:none}' +
    '.zo-badge.sm{font-size:12px;padding:4px 9px;top:8px;left:8px}' +
    '.zo-antes{text-decoration:line-through;opacity:.55;font-weight:500;margin-right:6px}' +
    '.zo-banner{display:flex;align-items:center;gap:10px;background:rgba(0,194,181,.12);border:1px solid rgba(0,194,181,.55);color:#BFF3EF;' +
    'border-radius:12px;padding:12px 14px;margin:12px 0;font-size:14px;font-weight:700;line-height:1.35}' +
    '.zo-banner b{color:#00C2B5;font-size:16px}';
  document.head.appendChild(css);

  var hoyMiami = function () { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); };
  var redondear = function (n) { return Math.round(n * 100) / 100; };
  var dinero = function (n) { n = redondear(Number(n) || 0); return '$' + (n % 1 ? n.toFixed(2) : String(n)); };

  window.ZO = {
    // apiFn: la función api(path) de cada página (usa la llave pública)
    cargar: function (apiFn, companyId, rubro) {
      if (!companyId || !/^[0-9a-f-]{36}$/i.test(companyId)) return Promise.resolve([]);
      return apiFn('offers?company_id=eq.' + companyId + '&rubro=eq.' + rubro + '&activo=eq.true&hasta=gte.' + hoyMiami() + '&select=service_id,porcentaje,hasta')
        .then(function (f) { return Array.isArray(f) ? f : []; }).catch(function () { return []; });
    },
    // La mejor oferta que aplica a un servicio (o a todo el negocio si serviceId es null)
    para: function (lista, serviceId) {
      var mejor = null;
      (lista || []).forEach(function (o) {
        if (serviceId && o.service_id && o.service_id !== serviceId) return;
        if (!(o.porcentaje >= 1 && o.porcentaje <= 50)) return;
        if (!mejor || o.porcentaje > mejor.porcentaje) mejor = { porcentaje: o.porcentaje, hasta: o.hasta };
      });
      return mejor;
    },
    precio: function (p, of) { return of ? redondear(p * (100 - of.porcentaje) / 100) : p; },
    dinero: dinero,
    // "<s>$500</s> $400" (o solo "$500" sin oferta)
    html: function (p, of) { return of && p > 0 ? '<span class="zo-antes">' + dinero(p) + '</span>' + dinero(this.precio(p, of)) : dinero(p); },
    badge: function (of, chico) { return of ? '<div class="zo-badge' + (chico ? ' sm' : '') + '">−' + of.porcentaje + '%</div>' : ''; },
    // Sin foto: la etiqueta va arriba del nombre, sin tapar nada
    badgeInline: function (of) { return of ? '<div class="zo-badge inline">−' + of.porcentaje + '%</div>' : ''; },
    fecha: function (iso, lang) {
      var m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return '';
      return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(lang === 'en' ? 'en-US' : 'es-US', { day: 'numeric', month: 'long' });
    },
    banner: function (of, lang) {
      if (!of) return '';
      var f = this.fecha(of.hasta, lang);
      return '<div class="zo-banner"><b>−' + of.porcentaje + '%</b><span>' + (lang === 'en'
        ? 'Offer: ' + of.porcentaje + '% off until ' + f
        : 'Oferta: ' + of.porcentaje + '% de descuento hasta el ' + f) + '</span></div>';
    }
  };
})();
