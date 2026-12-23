// netlify/functions/create-booking.js
// Crea una SOLICITUD de reserva (siempre status 'Pendiente') desde la web
// pública, usando la clave secreta del servidor. Reemplaza lo que antes hacía
// el navegador con la clave pública:
//   - buscar/crear el cliente (antes la web descargaba TODOS los clientes)
//   - insertar en service_bookings
//   - leer el push_token del proveedor y avisarle
//
// POST /.netlify/functions/create-booking
// { service_id, fecha_hora, direccion?, zip?, notas, nombre, telefono, email,
//   y lo que eligió el cliente: opcion/horas (yate), categoria (car wash),
//   tamano/addons/habitaciones_extra (limpieza) }
//
// El PRECIO y la DURACIÓN los calcula el servidor con la configuración guardada
// del negocio (netlify/lib/precios.js), y ahí mismo se aplica la oferta vigente.
// Lo que mande el navegador como precio_total se ignora.
//
// El navegador solo decide los campos de la solicitud; el servidor fuerza
// status = 'Pendiente', toma la marina del propio yate y comprueba que el
// servicio exista, esté activo y que ese horario no esté ya tomado.

// Producción o pruebas según el contexto de Netlify (nunca escrita aquí).
const { precioReserva, ofertaVigente, aplicarOferta } = require('../lib/precios');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

const TITULOS = {
  yacht: 'Nueva Reserva de Yate (Web)',
  carwash: 'Nueva Reserva de Carwash (Web)',
  cleaning: 'Nueva Reserva de Limpieza (Web)'
};

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});

const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Lista de ZIP del negocio ("33126, 33165"). Vacía = atiende cualquier código postal.
const zipsDe = (t) => String(t || '').split(/[\s,;]+/).map(z => z.trim()).filter(z => /^\d{5}$/.test(z));
const zipDeDireccion = (dir) => { const m = String(dir || '').match(/\((\d{5})\)\s*$/); return m ? m[1] : ''; };

async function sb(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: opts.method || 'GET',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (!res.ok) throw new Error('supabase ' + res.status + ' ' + (await res.text()).slice(0, 200));
  return res.json();
}

// Misma lógica que tenía bote.html: primero por correo, luego por teléfono,
// y si no existe se crea. Ahora pasa en el servidor y solo trae los clientes
// que coinciden, no la lista completa.
async function buscarOCrearCliente(companyId, nombre, telefono, email) {
  try {
    // ilike = sin distinguir mayúsculas; se escapan los comodines % y _
    // para que un correo no pueda coincidir con el de otro cliente.
    if (!email.includes('*')) {
      const patron = email.toLowerCase().replace(/[\\%_]/g, m => '\\' + m);
      const porEmail = await sb(`clients?company_id=eq.${companyId}&email=ilike.${encodeURIComponent(patron)}&select=id&limit=1`);
      if (porEmail && porEmail[0]) return porEmail[0].id;
    }

    // Compara los últimos 10 dígitos: "+1 (305) 555-1234" = "305-555-1234".
    const ult10 = (t) => String(t || '').replace(/[^0-9]/g, '').slice(-10);
    const digitos = ult10(telefono);
    if (digitos.length >= 7) {
      const candidatos = await sb(`clients?company_id=eq.${companyId}&phone=not.is.null&select=id,phone&limit=1000`);
      const porTel = (candidatos || []).find(c => ult10(c.phone) === digitos);
      if (porTel) return porTel.id;
    }

    const nuevo = await sb('clients', {
      method: 'POST',
      body: { company_id: companyId, full_name: nombre, phone: telefono, email }
    });
    return nuevo && nuevo[0] ? nuevo[0].id : null;
  } catch (e) {
    return null; // igual que antes: si falla el cliente, la reserva sigue
  }
}

async function avisarProveedor(providerId, titulo, cuerpo) {
  try {
    if (!providerId || !UUID.test(providerId)) return;
    const cond = await sb(`conductors?id=eq.${providerId}&select=push_token`);
    const token = cond && cond[0] && cond[0].push_token;
    // Rastro para verificar a quién se avisó (solo el final del token, nunca completo).
    console.log('aviso-push', JSON.stringify({ provider_id: providerId, token_fin: token ? String(token).slice(-8) : null }));
    if (!token) return;
    const r = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to: token, title: titulo, body: cuerpo, sound: 'default' })
    });
    console.log('aviso-push-expo', r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.log('aviso-push-error', e && e.message); }
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!SERVICE_KEY || !SUPABASE_URL) return json(500, { error: 'SUPABASE_URL o SUPABASE_SERVICE_KEY no configurada' });

  let d;
  try { d = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'JSON inválido' }); }

  const serviceId = texto(d.service_id, 40);
  const nombre = texto(d.nombre, 100);
  const telefono = texto(d.telefono, 30);
  const email = texto(d.email, 150);
  const notas = texto(d.notas, 300);
  const direccion = texto(d.direccion, 200);
  const fecha = new Date(d.fecha_hora);

  if (!UUID.test(serviceId)) return json(400, { error: 'Servicio inválido' });
  if (!nombre) return json(400, { error: 'Falta el nombre' });
  if (telefono.replace(/[^0-9]/g, '').length < 7) return json(400, { error: 'Teléfono inválido: escribe al menos 7 dígitos' });
  if (!EMAIL.test(email)) return json(400, { error: 'Correo inválido' });
  if (isNaN(fecha.getTime())) return json(400, { error: 'Fecha inválida' });
  const ahora = Date.now();
  if (fecha.getTime() < ahora - 3600000 || fecha.getTime() > ahora + 2 * 365 * 86400000) {
    return json(400, { error: 'Fecha fuera de rango' });
  }

  try {
    const servicios = await sb(`services?id=eq.${serviceId}&activo=eq.true&select=id,type,nombre,precio_base,company_id,provider_id,atributos_json`);
    const s = servicios && servicios[0];
    if (!s) return json(404, { error: 'Servicio no disponible' });

    // Precio real (nunca el del navegador) y oferta vigente del negocio.
    const calc = precioReserva(s, d, fecha);
    if (calc.error) return json(400, { error: calc.error });
    const oferta = await ofertaVigente(sb, s);
    const precio = aplicarOferta(calc.precio, oferta);
    const duracion = calc.duracion;

    const fechaIso = fecha.toISOString();
    const tomado = await sb(`service_bookings?service_id=eq.${serviceId}&fecha_hora=eq.${encodeURIComponent(fechaIso)}&status=in.(Pendiente,Confirmado,Bloqueado)&select=id&limit=1`);
    if (tomado && tomado.length) return json(409, { error: 'Ese horario ya no está disponible' });

    const attrs = s.atributos_json || {};
    const esYate = s.type === 'yacht';

    // Car Wash y Limpieza: el servidor vuelve a comprobar la cobertura con la configuración guardada del negocio.
    let direccionFinal = direccion;
    if (s.type === 'carwash' || s.type === 'cleaning') {
      const zip = texto(d.zip, 10) || zipDeDireccion(direccion);
      if (!/^\d{5}$/.test(zip)) return json(400, { error: 'Falta un código postal de 5 números' });
      const col = s.type === 'carwash' ? 'carwash_zipcodes' : 'limpieza_zipcodes';
      const comp = s.company_id ? await sb(`companies?id=eq.${s.company_id}&select=${col}`) : [];
      const permitidos = zipsDe(comp && comp[0] && comp[0][col]);
      if (permitidos.length > 0 && !permitidos.includes(zip)) {
        console.log('zip-fuera', JSON.stringify({ service_id: s.id, zip }));
        return json(422, { error: 'Por ahora no atendemos en este código postal' });
      }
      // La dirección guardada siempre termina con el ZIP validado.
      direccionFinal = direccion.replace(/\s*\(\d{5}\)\s*$/, '') + ' (' + zip + ')';
    }
    const clientId = esYate && s.company_id ? await buscarOCrearCliente(s.company_id, nombre, telefono, email) : null;

    const notasFinal = [calc.detalle, oferta ? `Oferta ${oferta.porcentaje}% (antes $${calc.precio.toFixed(2)})` : '', 'Reserva desde la web'].filter(Boolean).join(' · ').slice(0, 300);
    const fila = {
      service_id: s.id,
      client_id: clientId,
      fecha_hora: fechaIso,
      status: 'Pendiente',
      direccion_o_marina: esYate ? (attrs.marina || '') : direccionFinal,
      precio_total: precio,
      notas: notasFinal,
      guest_name: nombre,
      guest_phone: telefono,
      guest_email: email
    };
    if (duracion) fila.duracion_min = duracion;

    const creada = await sb('service_bookings', { method: 'POST', body: fila });
    const id = creada && creada[0] && creada[0].id;
    console.log('reserva-creada', JSON.stringify({ id, service_id: s.id, tipo: s.type, provider_id: s.provider_id }));

    const nombreServicio = attrs.nombre_bote || s.nombre || '';
    const detalle = notasFinal.replace(/\s*·\s*Reserva desde la web\s*$/, '');
    await avisarProveedor(
      s.provider_id,
      TITULOS[s.type] || 'Nueva Reserva (Web)',
      [nombreServicio, detalle, '$' + Math.round(precio), nombre].filter(Boolean).join(' · ')
    );

    return json(200, { ok: true, id: id || null, precio_total: precio, precio_original: calc.precio, oferta: oferta || null });
  } catch (e) {
    console.log('create-booking error:', e && e.message);
    return json(500, { error: 'No se pudo crear la reserva' });
  }
};
