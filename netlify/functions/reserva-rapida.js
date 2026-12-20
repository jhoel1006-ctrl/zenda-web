// netlify/functions/reserva-rapida.js
// Reserva rápida para un cliente que YA reservó antes con el negocio (Car Wash o Limpieza).
// El enlace lleva solo: r = id de su reserva anterior, s = servicio, fecha, hora y el tamaño
// (tam, Limpieza) o el tipo de vehículo (cat, Car Wash). Nunca lleva datos personales.
//
// GET  /.netlify/functions/reserva-rapida?r=&s=&fecha=YYYY-MM-DD&hora=H:MM&tam=|cat=
//      → lo que muestra la página: negocio, servicio, precio, fecha, hora y el cliente
//        (nombre y dirección completos; teléfono y correo recortados).
// POST mismo cuerpo en JSON → crea la solicitud (status Pendiente) con los datos de la
//      reserva anterior. El precio, la duración, la cobertura del ZIP y el horario libre
//      los decide el servidor, nunca el navegador.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZONA = 'America/New_York';
const DIAS_ATRAS_MAX = 365;   // la reserva anterior debe ser del último año

const TAMANOS = { studio: 'Studio', '1br': '1 Habitación', '2br': '2 Habitaciones', '3br': '3+ Habitaciones' };
const CATEGORIAS = { sedan: 'Sedan & Compact', suv2: 'SUV 2 Rows', suv3: 'SUV 3 Rows / Large', pickup: 'Pickup & Truck' };

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});

async function sb(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opts.method || 'GET',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (!res.ok) throw new Error('supabase ' + res.status + ' ' + (await res.text()).slice(0, 200));
  return res.json();
}

// Fecha y hora de Miami → instante real (maneja el cambio de horario).
function instanteMiami(y, m, d, h, mi) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const partes = (t) => {
    const p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: ZONA, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(t)).forEach(x => { p[x.type] = x.value; });
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  };
  const off = partes(guess) - guess;
  let t = guess - off;
  const off2 = partes(t) - t;
  if (off2 !== off) t = guess - off2;
  return new Date(t);
}
const diaSemanaMiami = (fecha) => ({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 })[new Intl.DateTimeFormat('en-US', { timeZone: ZONA, weekday: 'short' }).format(fecha)];

const zipsDe = (t) => String(t || '').split(/[\s,;]+/).map(z => z.trim()).filter(z => /^\d{5}$/.test(z));
const zipDe = (dir) => { const m = String(dir || '').match(/\((\d{5})\)\s*$/) || String(dir || '').match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/); return m ? m[1] : ''; };
const recortarTel = (t) => { const d = String(t || '').replace(/[^0-9]/g, ''); return d.length >= 4 ? '•••• ' + d.slice(-4) : ''; };
const recortarCorreo = (e) => { const m = String(e || '').match(/^([^@]+)@(.+)$/); return m ? m[1].slice(0, 1) + '•••@' + m[2] : ''; };

// Revisa todo y arma la reserva. Devuelve { error, status } o { vista, fila, servicio }.
async function preparar(q) {
  const r = String(q.r || ''), s = String(q.s || '');
  const fm = String(q.fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})$/), hm = String(q.hora || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!UUID.test(r) || !UUID.test(s) || !fm || !hm) return { status: 400, error: 'Enlace incompleto' };

  const prev = (await sb(`service_bookings?id=eq.${r}&select=id,status,fecha_hora,service_id,client_id,guest_name,guest_phone,guest_email,direccion_o_marina,services(company_id,type)`))[0];
  if (!prev || !prev.services || !['Confirmado'].includes(prev.status)) return { status: 404, error: 'Este enlace ya no es válido' };
  if (Date.now() - new Date(prev.fecha_hora).getTime() > DIAS_ATRAS_MAX * 86400000) return { status: 410, error: 'Este enlace venció' };
  if (!prev.guest_name || String(prev.guest_phone || '').replace(/[^0-9]/g, '').length < 7) return { status: 422, error: 'Faltan datos del cliente' };

  const svc = (await sb(`services?id=eq.${s}&activo=eq.true&select=id,type,nombre,company_id,provider_id,atributos_json`))[0];
  if (!svc || svc.company_id !== prev.services.company_id || !['carwash', 'cleaning'].includes(svc.type)) return { status: 404, error: 'Servicio no disponible' };
  const a = svc.atributos_json || {};
  const comp = (await sb(`companies?id=eq.${svc.company_id}&select=*`))[0] || {};
  const pre = svc.type === 'carwash' ? 'carwash_' : 'limpieza_';

  // Precio, duración y detalle: siempre de la configuración del negocio.
  let precio = 0, duracion = 0, detalle = '';
  if (svc.type === 'cleaning') {
    const tam = String(q.tam || '');
    if (!TAMANOS[tam] || !(a.tamanos_activos || []).includes(tam)) return { status: 400, error: 'Tamaño no disponible' };
    precio = Number((a.tamanos_precio || {})[tam]) || 0; duracion = Number((a.tamanos_duracion || {})[tam]) || 120; detalle = TAMANOS[tam];
  } else {
    const cat = String(q.cat || '');
    if (!CATEGORIAS[cat] || !(a.categorias_activas || Object.keys(CATEGORIAS)).includes(cat)) return { status: 400, error: 'Tipo de vehículo no disponible' };
    precio = Number((a.categorias_precio || {})[cat]) || 0; duracion = Number(a.duracion_min) || 90; detalle = CATEGORIAS[cat];
  }
  if (!(precio > 0)) return { status: 400, error: 'Ese servicio no tiene precio' };

  // Cobertura: el ZIP de la dirección del cliente debe estar en la zona del negocio.
  const zip = zipDe(prev.direccion_o_marina);
  const permitidos = zipsDe(comp[pre + 'zipcodes']);
  if (permitidos.length && (!zip || !permitidos.includes(zip))) return { status: 422, error: 'Por ahora no atendemos en este código postal' };

  // Fecha y hora (hora de Miami): no en el pasado, dentro del horario de ese día y sin cruzarse con otra cita.
  const inicio = instanteMiami(+fm[1], +fm[2], +fm[3], +hm[1], +hm[2]);
  const fin = new Date(inicio.getTime() + duracion * 60000);
  const base = {
    negocio: { nombre: comp[pre + 'business_name'] || '', logo: comp[pre + 'logo_url'] || '', slug: comp[pre + 'slug'] || '' },
    rubro: svc.type === 'carwash' ? 'carwash' : 'limpieza',
    servicio: { nombre: svc.nombre || '', detalle }, precio, duracion_min: duracion, fecha_hora: inicio.toISOString(),
    cliente: { nombre: prev.guest_name, direccion: String(prev.direccion_o_marina || '').replace(/\s*\(\d{5}\)\s*$/, ''), zip, telefono: recortarTel(prev.guest_phone), correo: recortarCorreo(prev.guest_email) },
    deposito: { tipo: comp[pre + 'deposit_type'] || 'none', valor: Number(comp[pre + 'deposit_value']) || 0, enlace_pago: comp[pre + 'stripe_link'] || '' },
  };
  let motivo = '';
  if (inicio.getTime() < Date.now() + 15 * 60000 || inicio.getTime() > Date.now() + 90 * 86400000) motivo = 'pasado';
  else {
    const h = (a.horario_semana || [])[diaSemanaMiami(inicio)];
    const finDia = instanteMiami(+fm[1], +fm[2], +fm[3], h ? parseInt(h.cierre, 10) : 18, 0);
    const iniDia = instanteMiami(+fm[1], +fm[2], +fm[3], h ? parseInt(h.apertura, 10) : 8, 0);
    if ((h && !h.activo) || inicio < iniDia || fin > finDia) motivo = 'fuera_horario';
    else {
      // Lo ocupado de TODOS los servicios del mismo proveedor ese día (como la página pública).
      const servs = await sb(`services?provider_id=eq.${svc.provider_id}&select=id`);
      const ids = (servs || []).map(x => x.id).filter(x => UUID.test(x));
      const desde = new Date(inicio.getTime() - 24 * 3600000).toISOString(), hasta = new Date(fin.getTime() + 24 * 3600000).toISOString();
      const ocup = ids.length ? await sb(`service_bookings?service_id=in.(${ids.join(',')})&status=in.(Pendiente,Confirmado,Bloqueado)&fecha_hora=gte.${encodeURIComponent(desde)}&fecha_hora=lt.${encodeURIComponent(hasta)}&select=fecha_hora,duracion_min`) : [];
      if ((ocup || []).some(o => { const oi = new Date(o.fecha_hora).getTime(); const of = oi + (Number(o.duracion_min) || 60) * 60000; return inicio.getTime() < of && fin.getTime() > oi; })) motivo = 'ocupado';
    }
  }
  const fila = {
    service_id: svc.id, client_id: prev.client_id || null, fecha_hora: inicio.toISOString(), status: 'Pendiente',
    direccion_o_marina: prev.direccion_o_marina, precio_total: precio, duracion_min: duracion,
    notas: detalle + ' · Reserva rápida desde tu enlace',
    visto_por_proveedor: false,
    guest_name: prev.guest_name, guest_phone: prev.guest_phone, guest_email: prev.guest_email
  };
  return { vista: { ...base, disponible: !motivo, motivo }, fila, servicio: svc };
}

async function avisarProveedor(providerId, titulo, cuerpo) {
  try {
    if (!providerId || !UUID.test(providerId)) return;
    const cond = await sb(`conductors?id=eq.${providerId}&select=push_token`);
    const token = cond && cond[0] && cond[0].push_token;
    console.log('aviso-push', JSON.stringify({ provider_id: providerId, token_fin: token ? String(token).slice(-8) : null }));
    if (!token) return;
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to: token, title: titulo, body: cuerpo, sound: 'default' })
    });
  } catch (e) { console.log('aviso-push-error', e && e.message); }
}

exports.handler = async (event) => {
  if (!SERVICE_KEY || !SUPABASE_URL) return json(500, { error: 'SUPABASE_URL o SUPABASE_SERVICE_KEY no configurada' });
  let q;
  if (event.httpMethod === 'GET') q = event.queryStringParameters || {};
  else if (event.httpMethod === 'POST') { try { q = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'JSON inválido' }); } }
  else return json(405, { error: 'Method not allowed' });

  try {
    const p = await preparar(q);
    if (p.error) return json(p.status, { error: p.error });
    if (event.httpMethod === 'GET') return json(200, p.vista);
    if (!p.vista.disponible) return json(409, { error: 'Ese horario ya no está disponible', motivo: p.vista.motivo });
    const creada = await sb('service_bookings', { method: 'POST', body: p.fila });
    const id = creada && creada[0] && creada[0].id;
    console.log('reserva-rapida-creada', JSON.stringify({ id, service_id: p.servicio.id, provider_id: p.servicio.provider_id }));
    const cuando = new Date(p.fila.fecha_hora).toLocaleString('es-US', { timeZone: 'America/New_York', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const primerNombre = String(p.fila.guest_name || 'Tu cliente').trim().split(/\s+/)[0];
    await avisarProveedor(p.servicio.provider_id,
      '🔗 ' + primerNombre + ' reservó con tu enlace',
      'Reservó con el enlace que le enviaste. ' + [cuando, p.fila.notas.replace(/\s*·\s*Reserva rápida desde tu enlace\s*$/, ''), '$' + p.fila.precio_total.toFixed(0)].filter(Boolean).join(' · ') + '. Ábrela para confirmarla.');
    return json(200, { ok: true, id: id || null });
  } catch (e) {
    console.log('reserva-rapida error:', e && e.message);
    return json(500, { error: 'No se pudo completar la reserva' });
  }
};
