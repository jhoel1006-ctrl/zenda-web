// netlify/lib/precios.js
// Precio real de una reserva, calculado SIEMPRE en el servidor con la configuración
// guardada del negocio (el navegador solo dice qué eligió el cliente).
// Lo usan create-booking, reserva-rapida y marketplace. También aplica las ofertas.

const ZONA = 'America/New_York';
const TAMANOS = { studio: 'Studio', '1br': '1 Habitación', '2br': '2 Habitaciones', '3br': '3+ Habitaciones' };
const CATEGORIAS = { sedan: 'Sedan & Compact', suv2: 'SUV 2 Rows', suv3: 'SUV 3 Rows / Large', pickup: 'Pickup & Truck' };

// Día en Miami de un instante: { iso: 'YYYY-MM-DD', dow: 0-6, y }
function diaMiami(fecha) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' })
    .formatToParts(fecha).forEach(x => { p[x.type] = x.value; });
  return { iso: `${p.year}-${p.month}-${p.day}`, dow: { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday], y: +p.year };
}
const hoyMiami = () => diaMiami(new Date()).iso;

// Feriados federales de EE. UU. (igual que bote.html)
function feriadosUS(y) {
  const iso = (m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const nth = (m, dow, n) => {
    if (n > 0) { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + ((dow - first + 7) % 7) + (n - 1) * 7; }
    const last = new Date(Date.UTC(y, m, 0)); return last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7);
  };
  return [iso(1, 1), iso(1, nth(1, 1, 3)), iso(2, nth(2, 1, 3)), iso(5, nth(5, 1, -1)), iso(6, 19), iso(7, 4),
    iso(9, nth(9, 1, 1)), iso(10, nth(10, 1, 2)), iso(11, 11), iso(11, nth(11, 4, 4)), iso(12, 25)];
}
function tipoDia(fecha, a) {
  const d = diaMiami(fecha);
  if (Array.isArray(a.festivos) && a.festivos.includes(d.iso)) return 'festivo';
  if (a.festivos_auto !== false && feriadosUS(d.y).includes(d.iso)) return 'festivo';
  return (d.dow === 0 || d.dow === 6) ? 'fin_semana' : 'normal';
}
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

// svc: { type, precio_base, atributos_json }   d: lo que eligió el cliente   fecha: Date
// Devuelve { precio, duracion, detalle } o { error }
function precioReserva(svc, d, fecha) {
  const a = svc.atributos_json || {};
  d = d || {};
  if (svc.type === 'yacht') {
    const tipo = tipoDia(fecha, a);
    const festivoTxt = tipo === 'festivo' ? ' (festivo)' : '';
    const op = d.opcion === undefined || d.opcion === null || d.opcion === '' ? 'hora' : String(d.opcion);
    if (op !== 'hora') {
      const p = Array.isArray(a.paquetes) ? a.paquetes[parseInt(op, 10)] : null;
      if (!/^\d{1,2}$/.test(op) || !p) return { error: 'Paquete no disponible' };
      let precio = num(p.precio);
      if (tipo === 'festivo' && num(p.precio_festivo)) precio = num(p.precio_festivo);
      else if ((tipo === 'festivo' || tipo === 'fin_semana') && num(p.precio_fin_semana)) precio = num(p.precio_fin_semana);
      if (!(precio > 0)) return { error: 'Ese paquete no tiene precio' };
      return { precio, duracion: Math.round(num(p.horas) * 60) || null, detalle: 'Paquete ' + num(p.horas) + ' horas' + festivoTxt };
    }
    const horas = parseInt(d.horas, 10);
    const min = parseInt(a.min_horas, 10) || 4;
    if (!(horas >= min && horas <= 24)) return { error: `Elige entre ${min} y 24 horas` };
    let hora = num(svc.precio_base);
    if (tipo === 'festivo' && num(a.precio_festivo)) hora = num(a.precio_festivo);
    else if ((tipo === 'festivo' || tipo === 'fin_semana') && num(a.precio_fin_semana)) hora = num(a.precio_fin_semana);
    if (!(hora > 0)) return { error: 'Ese yate no tiene precio' };
    return { precio: hora * horas, duracion: horas * 60, detalle: horas + ' horas' + festivoTxt };
  }
  if (svc.type === 'carwash') {
    const cat = String(d.categoria || '');
    const activas = Array.isArray(a.categorias_activas) && a.categorias_activas.length ? a.categorias_activas : Object.keys(a.categorias_precio || {});
    const precio = num((a.categorias_precio || {})[cat]);
    if (!CATEGORIAS[cat] || !activas.includes(cat) || !(precio > 0)) return { error: 'Tipo de vehículo no disponible' };
    return { precio, duracion: Math.round(num(a.duracion_min)) || 90, detalle: CATEGORIAS[cat] };
  }
  if (svc.type === 'cleaning') {
    const tam = String(d.tamano || '');
    const precioBase = num((a.tamanos_precio || {})[tam]);
    if (!TAMANOS[tam] || !(a.tamanos_activos || []).includes(tam) || !(precioBase > 0)) return { error: 'Tamaño no disponible' };
    let precio = precioBase, duracion = num((a.tamanos_duracion || {})[tam]) || 120;
    const partes = [TAMANOS[tam]];
    const elegidos = Array.isArray(d.addons) ? d.addons.map(String).slice(0, 20) : [];
    (a.addons || []).forEach(ad => {
      if (ad && elegidos.includes(String(ad.key))) { precio += num(ad.precio); duracion += num(ad.duracion_extra_min); partes.push(String(ad.label || ad.nombre || ad.key)); }
    });
    const extra = parseInt(d.habitaciones_extra, 10) || 0;
    if (extra < 0 || extra > 20) return { error: 'Habitaciones adicionales inválidas' };
    if (extra > 0) {
      if (!(a.habitacion_adicional && a.habitacion_adicional.activo)) return { error: 'Este negocio no ofrece habitaciones adicionales' };
      precio += num(a.habitacion_adicional.precio) * extra;
      duracion += num(a.habitacion_adicional.duracion_extra_min) * extra;
      partes.push('+' + extra + ' habitación' + (extra === 1 ? '' : 'es'));
    }
    return { precio, duracion: Math.round(duracion), detalle: partes.join(' + ') };
  }
  return { error: 'Servicio no disponible' };
}

// La mejor oferta vigente para un servicio (o null). Si la tabla aún no existe, no hay ofertas.
async function ofertaVigente(sb, svc) {
  if (!svc || !svc.company_id) return null;
  try {
    const filas = await sb(`offers?company_id=eq.${svc.company_id}&rubro=eq.${svc.type}&activo=eq.true&hasta=gte.${hoyMiami()}&select=service_id,porcentaje,hasta`);
    const validas = (filas || []).filter(o => !o.service_id || o.service_id === svc.id)
      .filter(o => Number.isInteger(o.porcentaje) && o.porcentaje >= 1 && o.porcentaje <= 50);
    if (!validas.length) return null;
    validas.sort((x, y) => y.porcentaje - x.porcentaje);
    return { porcentaje: validas[0].porcentaje, hasta: validas[0].hasta };
  } catch (e) { return null; }
}
const aplicarOferta = (precio, oferta) => oferta ? Math.round(precio * (100 - oferta.porcentaje)) / 100 : precio;

module.exports = { precioReserva, ofertaVigente, aplicarOferta, diaMiami, hoyMiami, tipoDia, TAMANOS, CATEGORIAS };
