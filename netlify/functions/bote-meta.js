// netlify/functions/bote-meta.js
// Sirve /bote/:slug. Lee el bote.html real (sin tocarlo), le inyecta
// meta tags Open Graph/Twitter con los datos del yate desde Supabase,
// y devuelve el HTML completo. El resto de la página (calendario,
// reserva, etc.) sigue funcionando igual, con el JS del lado del cliente.

// URL y llave pública vienen de Netlify (producción o pruebas según el contexto).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
// Sube una imagen genérica de Zenda (1200x630px recomendado) a la raíz del sitio
// con este nombre exacto, para cuando un bote no tenga fotos cargadas todavía.

exports.handler = async (event) => {
  // La plantilla se pide al MISMO despliegue que recibió la visita (producción o vista previa).
  let ORIGEN = process.env.URL || 'https://zendaapp.app';
  try { if (event.rawUrl) ORIGEN = new URL(event.rawUrl).origin; } catch (e) {}
  // Links públicos (Open Graph): el dominio principal del sitio.
  const SITE_URL = process.env.URL || ORIGEN;
  const FALLBACK_IMAGE = `${SITE_URL}/og-default.jpg`;
  // El nombre de la empresa/yate viene en la dirección (/bote/NOMBRE). Al redirigir, Netlify
  // no siempre pasa ?slug=, así que también se lee de la ruta original.
  const slug = slugDeRuta(event, 'bote');

  // El HTML base (bote.html) no se toca ni se duplica: se lee tal cual está publicado.
  const templateRes = await fetch(`${ORIGEN}/bote.html`);
  let html = await templateRes.text();

  if (!slug || !SUPABASE_URL || !SUPABASE_KEY) {
    return respond(html);
  }

  try {
    const url =
      `${SUPABASE_URL}/rest/v1/services?slug=eq.${encodeURIComponent(slug)}` +
      `&type=eq.yacht&activo=eq.true` +
      `&select=*,companies(yacht_business_name,yacht_logo_url,company_slug)`;

    const res = await fetch(url, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` }
    });
    const boats = await res.json();

    if (!boats || !boats.length) {
      // No existe ese bote: se sirve el HTML genérico, la página mostrará "No se encontró"
      return respond(html);
    }

    const b = boats[0];
    const a = b.atributos_json || {};
    const nombreBote = a.nombre_bote || b.nombre;
    const empresa = (b.companies && b.companies.yacht_business_name) || 'Zenda';
    // Enlace de un yate: su foto. Sin fotos: el logo de la empresa. Sin nada: Zenda.
    const logoEmp = b.companies && httpsOk(b.companies.yacht_logo_url);
    const fotoY = httpsOk(a.fotos && a.fotos[0]);
    const foto = fotoY || logoEmp || FALLBACK_IMAGE;
    const tarjeta = !fotoY && logoEmp ? 'summary' : 'summary_large_image';

    const title = `${nombreBote} — Zenda Yates`;

    const detalles = [];
    if (a.capacidad) detalles.push(`${a.capacidad} personas`);
    if (a.marina) detalles.push(a.marina);
    if (b.precio_base) detalles.push(`desde $${b.precio_base}/hora`);
    const description = detalles.length
      ? `${empresa} · ${detalles.join(' · ')}`
      : `Reserva este yate con ${empresa} en Zenda.`;

    const pageUrl = `${SITE_URL}/bote/${encodeURIComponent(slug)}`;

    html = injectMeta(html, { title, description, image: foto, url: pageUrl, tarjeta });

    // Bonus para SEO: el nombre del bote queda en el HTML crudo desde el servidor,
    // no solo después de que corra el JS del cliente.
    html = html.replace(
      '<h1 id="boat-name"></h1>',
      `<h1 id="boat-name">${escapeHtml(nombreBote)}</h1>`
    );

    return respond(html);
  } catch (e) {
    // Si algo falla (Supabase caído, etc.), se sirve el HTML normal sin bloquear la página.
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
