// netlify/functions/availability.js
// Devuelve SOLO las horas ocupadas (fecha_hora + duración) de uno o varios
// servicios activos. Usa la clave secreta del servidor, así el navegador ya no
// lee la tabla service_bookings directamente (donde también viven nombre,
// teléfono y correo de los clientes).
//
// GET /.netlify/functions/availability?service_ids=ID1,ID2&desde=ISO&hasta=ISO
//   service_ids  obligatorio, hasta 20 IDs separados por coma
//   desde/hasta  opcionales (fechas ISO); si faltan se devuelve todo lo futuro

// Producción o pruebas según el contexto de Netlify (nunca escrita aquí).
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});

const fechaValida = (s) => typeof s === 'string' && s.length <= 40 && !isNaN(Date.parse(s));

async function sb(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
  });
  if (!res.ok) throw new Error('supabase ' + res.status);
  return res.json();
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  if (!SERVICE_KEY || !SUPABASE_URL) return json(500, { error: 'SUPABASE_URL o SUPABASE_SERVICE_KEY no configurada' });

  const q = event.queryStringParameters || {};
  const ids = String(q.service_ids || '').split(',').map(s => s.trim()).filter(Boolean);
  if (ids.length === 0 || ids.length > 20 || !ids.every(id => UUID.test(id))) {
    return json(400, { error: 'service_ids inválido' });
  }
  if ((q.desde && !fechaValida(q.desde)) || (q.hasta && !fechaValida(q.hasta))) {
    return json(400, { error: 'Fecha inválida' });
  }

  try {
    // Solo servicios activos: un servicio desactivado no expone su agenda.
    const activos = await sb(`services?id=in.(${ids.join(',')})&activo=eq.true&select=id`);
    const idsActivos = (activos || []).map(s => s.id);
    if (idsActivos.length === 0) return json(200, []);

    const desde = q.desde ? new Date(q.desde).toISOString() : new Date(Date.now() - 86400000).toISOString();
    let path = `service_bookings?service_id=in.(${idsActivos.join(',')})` +
      `&status=in.(Pendiente,Confirmado,Bloqueado)` +
      `&fecha_hora=gte.${encodeURIComponent(desde)}`;
    if (q.hasta) path += `&fecha_hora=lte.${encodeURIComponent(new Date(q.hasta).toISOString())}`;
    path += `&select=fecha_hora,duracion_min&order=fecha_hora.asc&limit=2000`;

    const data = await sb(path);
    return json(200, (data || []).map(d => ({ fecha_hora: d.fecha_hora, duracion_min: d.duracion_min })));
  } catch (e) {
    return json(500, { error: 'No se pudo consultar' });
  }
};
