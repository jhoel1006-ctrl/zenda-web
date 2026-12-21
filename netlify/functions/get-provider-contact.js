// netlify/functions/get-provider-contact.js
// Recibe ?provider_id=... y devuelve SOLO { phone, full_name } de ESE proveedor,
// usando la clave secreta del servidor. El navegador ya no puede usar la clave
// pública para consultar la tabla conductors directamente (donde también viven
// email, government_id, push_token, etc. de TODOS los proveedores).

// Producción o pruebas según el contexto de Netlify (nunca escrita aquí).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  if (!SERVICE_KEY || !SUPABASE_URL) {
    return { statusCode: 500, body: JSON.stringify({ error: 'SUPABASE_URL o SUPABASE_SERVICE_KEY no configurada' }) };
  }

  const providerId = event.queryStringParameters && event.queryStringParameters.provider_id;
  if (!providerId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(providerId)) {
    return { statusCode: 400, body: JSON.stringify({ error: 'provider_id inválido' }) };
  }

  try {
    // Solo se da el contacto de quien tiene un servicio público activo (no de cualquier conductor o cliente).
    const pub = await fetch(
      `${SUPABASE_URL}/rest/v1/services?provider_id=eq.${encodeURIComponent(providerId)}&activo=eq.true&type=in.(yacht,carwash,cleaning)&select=id&limit=1`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    ).then(r => r.json()).catch(() => []);
    if (!Array.isArray(pub) || !pub.length) {
      return { statusCode: 404, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: null, full_name: null }) };
    }
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/conductors?id=eq.${encodeURIComponent(providerId)}&select=phone,full_name`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    );
    const data = await res.json();
    const conductor = data && data[0];

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: (conductor && conductor.phone) || null,
        full_name: (conductor && conductor.full_name) || null
      })
    };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: 'No se pudo consultar' }) };
  }
};
