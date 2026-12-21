// netlify/functions/limpieza-meta.js
// Sirve /limpieza/:slug. Lee el limpieza.html real (sin tocarlo), le inyecta
// meta tags Open Graph/Twitter con nombre y logo del proveedor de limpieza,
// y devuelve el HTML completo.

// URL y llave pública vienen de Netlify (producción o pruebas según el contexto).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

exports.handler = async (event) => {
  // La plantilla se pide al MISMO despliegue que recibió la visita (producción o vista previa).
  let ORIGEN = process.env.URL || 'https://zendaapp.app';
  try { if (event.rawUrl) ORIGEN = new URL(event.rawUrl).origin; } catch (e) {}
  // Links públicos (Open Graph): el dominio principal del sitio.
  const SITE_URL = process.env.URL || ORIGEN;
  const FALLBACK_IMAGE = `${SITE_URL}/og-default.jpg`;
  // El nombre de la empresa/yate viene en la dirección (/limpieza/NOMBRE). Al redirigir, Netlify
  // no siempre pasa ?slug=, así que también se lee de la ruta original.
  const slug = slugDeRuta(event, 'limpieza');

  const templateRes = await fetch(`${ORIGEN}/limpieza.html`);
  let html = await templateRes.text();

  if (!slug || !SUPABASE_URL || !SUPABASE_KEY) {
    return respond(html);
  }

  try {
    const url =
      `${SUPABASE_URL}/rest/v1/services?companies.limpieza_slug=eq.${encodeURIComponent(slug)}` +
      `&type=eq.cleaning&activo=eq.true` +
      `&select=*,companies!inner(id,limpieza_business_name,limpieza_logo_url,limpieza_description)`;

    const res = await fetch(url, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
    const services = await res.json();

    if (!services || !services.length) {
      return respond(html); // proveedor no existe: HTML genérico, la página mostrará "No se encontró"
    }

    const company = services[0].companies;
    const empresa = company.limpieza_business_name || 'Limpieza';
    const image = httpsOk(company.limpieza_logo_url) || FALLBACK_IMAGE;
    const tarjeta = httpsOk(company.limpieza_logo_url) ? 'summary' : 'summary_large_image';

    const title = `${empresa} — Limpieza | Zenda`;
    const description = company.limpieza_description
      ? `${empresa} · ${company.limpieza_description}`
      : `${empresa} · Limpieza residencial a domicilio. Reserva en línea en Zenda.`;
    const pageUrl = `${SITE_URL}/limpieza/${encodeURIComponent(slug)}`;

    html = injectMeta(html, { title, description, image, url: pageUrl, tarjeta });

    html = html.replace(
      '<h1 id="company-name">Limpieza</h1>',
      `<h1 id="company-name">${escapeHtml(empresa)}</h1>`
    );

    return respond(html);
  } catch (e) {
    return respond(html);
  }
};

function injectMeta(html, { title, description, image, url, tarjeta }) {
  html = html.replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`);

  const metaTags = `
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${image}">
  <meta property="og:url" content="${url}">
  <meta name="twitter:card" content="${tarjeta || 'summary_large_image'}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${image}">
  <meta name="description" content="${escapeHtml(description)}">
`;

  return html.replace('</head>', `${metaTags}</head>`);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function respond(html) {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
    body: html
  };
}

// Solo se usan imágenes https (las de Supabase Storage lo son).
function httpsOk(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : null; }

function slugDeRuta(event, seccion) {
  const q = event.queryStringParameters || {};
  if (q.slug) return String(q.slug);
  const rutas = [event.path || ''];
  try { if (event.rawUrl) rutas.push(new URL(event.rawUrl).pathname); } catch (e) {}
  for (const ruta of rutas) {
    const m = ruta.match(new RegExp('^/' + seccion + '/([^/?#]+)'));
    if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
  }
  return null;
}
