// netlify/functions/flota-meta.js
// Sirve /flota/:slug. Lee el flota.html real (sin tocarlo), le inyecta
// meta tags Open Graph/Twitter con nombre de la empresa, logo y cantidad
// de yates disponibles, y devuelve el HTML completo.

// URL y llave pública vienen de Netlify (producción o pruebas según el contexto).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
// Misma imagen genérica que en bote-meta.js — súbela una sola vez a la raíz del sitio.

exports.handler = async (event) => {
  // La plantilla se pide al MISMO despliegue que recibió la visita (producción o vista previa).
  let ORIGEN = process.env.URL || 'https://zendaapp.app';
  try { if (event.rawUrl) ORIGEN = new URL(event.rawUrl).origin; } catch (e) {}
  // Links públicos (Open Graph): el dominio principal del sitio.
  const SITE_URL = process.env.URL || ORIGEN;
  const FALLBACK_IMAGE = `${SITE_URL}/og-default.jpg`;
  // El nombre de la empresa/yate viene en la dirección (/flota/NOMBRE). Al redirigir, Netlify
  // no siempre pasa ?slug=, así que también se lee de la ruta original.
  const slug = slugDeRuta(event, 'flota');

  const templateRes = await fetch(`${ORIGEN}/flota.html`);
  let html = await templateRes.text();

  if (!slug || !SUPABASE_URL || !SUPABASE_KEY) {
    return respond(html);
  }

  try {
    const url =
      `${SUPABASE_URL}/rest/v1/services?companies.company_slug=eq.${encodeURIComponent(slug)}` +
      `&type=eq.yacht&activo=eq.true&order=created_at.asc` +
      `&select=*,companies!inner(id,yacht_business_name,yacht_logo_url)`;

    const res = await fetch(url, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
    const boats = await res.json();

    let empresa = null;
    let logo = null;
    let cantidad = 0;
    let fotoYate = null;

    if (boats && boats.length) {
      empresa = boats[0].companies.yacht_business_name;
      logo = boats[0].companies.yacht_logo_url;
      cantidad = boats.length;
      // Si la empresa no tiene logo, se usa la primera foto de sus yates.
      const conFoto = boats.find(b => b.atributos_json && Array.isArray(b.atributos_json.fotos) && /^https:\/\//.test(b.atributos_json.fotos[0] || ''));
      if (conFoto) fotoYate = conFoto.atributos_json.fotos[0];
    } else {
      // Puede que la flota exista pero no tenga yates activos todavía — revisamos companies directo
      const companyRes = await fetch(
        `${SUPABASE_URL}/rest/v1/companies?company_slug=eq.${encodeURIComponent(slug)}&select=yacht_business_name,yacht_logo_url`,
        { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
      );
      const companies = await companyRes.json();
      if (!companies || !companies.length) {
        return respond(html); // flota no existe: HTML genérico, la página mostrará "No se encontró"
      }
      empresa = companies[0].yacht_business_name;
      logo = companies[0].yacht_logo_url;
    }

    empresa = empresa || 'Flota';
    // Vista previa del enlace de la empresa: su logo. Sin logo: foto de un yate. Sin nada: Zenda.
    const image = httpsOk(logo) || httpsOk(fotoYate) || FALLBACK_IMAGE;
    const tarjeta = httpsOk(logo) ? 'summary' : 'summary_large_image';
    const title = `${empresa} — Flota de Yates | Zenda`;
    const description =
      cantidad > 0
        ? `${empresa} · ${cantidad} ${cantidad === 1 ? 'yate disponible' : 'yates disponibles'} en Zenda.`
        : `Reserva yates con ${empresa} en Zenda.`;
    const pageUrl = `${SITE_URL}/flota/${encodeURIComponent(slug)}`;

    html = injectMeta(html, { title, description, image, url: pageUrl, tarjeta });

    html = html.replace(
      '<h1 id="company-name">Flota</h1>',
      `<h1 id="company-name">${escapeHtml(empresa)}</h1>`
    );

    return respond(html);
  } catch (e) {
    return respond(html);
  }
};

function injectMeta(html, { title, description, image, url, tarjeta }) {
  html = html.replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  const img = imagenLigera(image, tarjeta, url);
  const medidas = img.w ? `\n  <meta property="og:image:width" content="${img.w}">\n  <meta property="og:image:height" content="${img.h}">\n  <meta property="og:image:type" content="image/jpeg">` : '';

  const metaTags = `
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(img.url)}">${medidas}
  <meta property="og:url" content="${url}">
  <meta name="twitter:card" content="${tarjeta || 'summary_large_image'}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(img.url)}">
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
