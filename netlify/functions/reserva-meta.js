// netlify/functions/reserva-meta.js
// Sirve /reserva (enlace de reserva rápida que el negocio le manda a su cliente).
// Lee el reserva.html real y le pone la vista previa con el nombre y logo del negocio.
// Solo usa el id del servicio (s) y la llave pública: no lee reservas ni datos del cliente.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

exports.handler = async (event) => {
  let ORIGEN = process.env.URL || 'https://zendaapp.app';
  try { if (event.rawUrl) ORIGEN = new URL(event.rawUrl).origin; } catch (e) {}
  const SITE_URL = process.env.URL || ORIGEN;
  const FALLBACK_IMAGE = `${SITE_URL}/og-default.jpg`;
  const q = event.queryStringParameters || {};
  const s = String(q.s || '');

  let html = await (await fetch(`${ORIGEN}/reserva.html`)).text();
  let title = 'Tu turno — Zenda';
  let description = 'Reserva tu turno en pocos toques con Zenda.';
  let image = FALLBACK_IMAGE;
  let tarjeta = 'summary_large_image';

  if (UUID.test(s) && SUPABASE_URL && SUPABASE_KEY) {
    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/services?id=eq.${s}&activo=eq.true` +
        `&select=type,companies(carwash_business_name,carwash_logo_url,limpieza_business_name,limpieza_logo_url)`,
        { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
      );
      const filas = await res.json();
      const sv = Array.isArray(filas) && filas[0];
      if (sv && sv.companies) {
        const cw = sv.type === 'carwash';
        const empresa = (cw ? sv.companies.carwash_business_name : sv.companies.limpieza_business_name) || '';
        const logo = httpsOk(cw ? sv.companies.carwash_logo_url : sv.companies.limpieza_logo_url);
        if (empresa) {
          title = `${empresa} te apartó un turno — Zenda`;
          description = `${empresa} · ${cw ? 'Car wash' : 'Limpieza'}. Toca para ver el turno y reservarlo.`;
        }
        if (logo) { image = logo; tarjeta = 'summary'; }
      }
    } catch (e) { /* si falla, queda la vista previa de Zenda */ }
  }

  const pageUrl = `${SITE_URL}/reserva`;
  const img = imagenLigera(image, tarjeta, pageUrl);
  const medidas = img.w ? `\n  <meta property="og:image:width" content="${img.w}">\n  <meta property="og:image:height" content="${img.h}">\n  <meta property="og:image:type" content="image/jpeg">` : '';
  html = html.replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace('</head>', `
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(img.url)}">${medidas}
  <meta name="twitter:card" content="${tarjeta}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(img.url)}">
</head>`);
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    body: html
  };
};

function httpsOk(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; }
function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// WhatsApp no muestra imágenes pesadas. Las fotos y logos de Supabase se mandan
// achicadas por el Image CDN de Netlify (cuadrado para logos, horizontal para fotos).
function imagenLigera(image, tarjeta, pageUrl) {
  const cuadrada = tarjeta === 'summary';
  const w = cuadrada ? 600 : 1200, h = cuadrada ? 600 : 630;
  if (typeof image !== 'string' || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(image)) return { url: image, w: null, h: null };
  let base = 'https://zendaapp.app';
  try { base = new URL(pageUrl).origin; } catch (e) {}
  return { url: `${base}/.netlify/images?url=${encodeURIComponent(image)}&w=${w}&h=${h}&fit=cover&fm=jpg&q=78`, w, h };
}
