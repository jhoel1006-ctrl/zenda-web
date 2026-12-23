// netlify/functions/marketplace.js
// GET /.netlify/functions/marketplace?rubro=yates|carwash|limpieza&zip=33126&fecha=2026-12-20&personas=8&cat=suv2&tam=2br&page=1
// Devuelve una página (12) de negocios/yates ya filtrados y ordenados por un puntaje justo (nadie paga por salir arriba).
// Solo datos públicos: nombre, logo, fotos, precio desde, zonas. Nunca datos de clientes.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const ZONA = 'America/New_York';
const POR_PAGINA = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAMANOS = ['studio', '1br', '2br', '3br'];
const CATEGORIAS = ['sedan', 'suv2', 'suv3', 'pickup'];

const json = (statusCode, body, cache) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': cache ? 'public, max-age=60' : 'no-store' },
  body: JSON.stringify(body)
});

async function sb(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } });
  if (!res.ok) throw new Error('supabase ' + res.status);
  return res.json();
}

const zipsDe = (t) => Array.from(new Set(String(t || '').split(/[\s,;]+/).filter(z => /^\d{5}$/.test(z))));
const diaMiami = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const sumarDias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };
const diaSemana = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
// Desempate que cambia cada día, para que no salga siempre el mismo arriba.
const rotacion = (id, hoy) => { let h = 0; const s = String(id) + hoy; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return (h % 1000) / 1000; };

// Precio "desde" según la opción elegida (o la más barata).
function precioDesde(svc, rubro, opcion) {
  const a = svc.atributos_json || {};
  if (rubro === 'carwash') {
    const p = a.categorias_precio || {}; const act = Array.isArray(a.categorias_activas) ? a.categorias_activas : Object.keys(p);
    const lista = (opcion ? act.filter(k => k === opcion) : act).map(k => Number(p[k])).filter(v => v > 0);
    return lista.length ? Math.min(...lista) : (opcion ? null : Number(svc.precio_base) || null);
  }
  if (rubro === 'limpieza') {
    const p = a.tamanos_precio || {}; const act = Array.isArray(a.tamanos_activos) ? a.tamanos_activos : Object.keys(p);
    const lista = (opcion ? act.filter(k => k === opcion) : act).map(k => Number(p[k])).filter(v => v > 0);
    return lista.length ? Math.min(...lista) : (opcion ? null : Number(svc.precio_base) || null);
  }
  return Number(a.precio_hora) || Number(svc.precio_base) || null;
}

// ¿Le queda espacio ese día? Minutos abiertos según su horario menos lo ocupado, contra el servicio más corto.
function tieneEspacio(servicios, ocupadas, iso) {
  const a = (servicios[0] && servicios[0].atributos_json) || {};
  const hs = Array.isArray(a.horario_semana) ? a.horario_semana : null;
  const h = hs ? hs[diaSemana(iso)] : { activo: true, apertura: '8', cierre: '18' };
  if (!h || h.activo === false) return false;
  const abiertos = (parseInt(h.cierre, 10) - parseInt(h.apertura, 10)) * 60;
  const corto = Math.min(...servicios.map(s => Number((s.atributos_json || {}).duracion_min) || 60), 60);
  const usados = ocupadas.filter(o => diaMiami(new Date(o.fecha_hora)) === iso).reduce((t, o) => t + (Number(o.duracion_min) || 60), 0);
  return abiertos - usados >= corto;
}

// Puntaje de 0 a 100 (más el impulso de negocio nuevo). Responder rápido y calificación aún no se miden:
// todos reciben la mitad de esos puntos por igual, así no cambian el orden hasta que existan los datos.
function puntaje({ realizados, rechazos, logo, descripcion, fotos, verificado, prontoLibre, creado, hoyISO }) {
  const respuesta = 12.5, calificacion = 12.5;
  const pRealizados = Math.min(realizados / 20, 1) * 15;
  const total = realizados + rechazos;
  const pConfiable = total ? (1 - rechazos / total) * 15 : 12;
  const pPerfil = (logo ? 3 : 0) + (descripcion ? 3 : 0) + (fotos ? 2 : 0) + (verificado ? 2 : 0);
  const pPronto = prontoLibre ? 10 : 0;
  const dias = creado ? (Date.parse(hoyISO) - Date.parse(String(creado).slice(0, 10))) / 86400000 : 999;
  const nuevo = dias >= 0 && dias < 14 ? 15 : 0;
  return { total: Math.round((respuesta + calificacion + pRealizados + pConfiable + pPerfil + pPronto + nuevo) * 10) / 10, nuevo: nuevo > 0 };
}

exports.handler = async (event) => {
  if (!SERVICE_KEY || !SUPABASE_URL) return json(500, { error: 'SUPABASE_URL o SUPABASE_SERVICE_KEY no configurada' });
  const q = event.queryStringParameters || {};
  const rubro = ['yates', 'carwash', 'limpieza'].includes(q.rubro) ? q.rubro : null;
  if (!rubro) return json(400, { error: 'rubro inválido' });
  const zip = /^\d{5}$/.test(q.zip || '') ? q.zip : '';
  const hoyISO = diaMiami(new Date());
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(q.fecha || '') && q.fecha >= hoyISO ? q.fecha : '';
  const personas = Math.min(Math.max(parseInt(q.personas, 10) || 0, 0), 200);
  const opcion = rubro === 'carwash' ? (CATEGORIAS.includes(q.cat) ? q.cat : '') : rubro === 'limpieza' ? (TAMANOS.includes(q.tam) ? q.tam : '') : '';
  const page = Math.min(Math.max(parseInt(q.page, 10) || 1, 1), 500);
  const manana = sumarDias(hoyISO, 1);

  try {
    const tipo = rubro === 'yates' ? 'yacht' : rubro === 'carwash' ? 'carwash' : 'cleaning';
    const pre = rubro === 'yates' ? 'yacht_' : rubro + '_';
    const servicios = await sb(`services?type=eq.${tipo}&activo=eq.true&select=id,slug,nombre,precio_base,provider_id,company_id,created_at,atributos_json,companies(id,created_at,company_slug,owner_conductor_id,${pre}business_name,${pre}logo_url,${pre}description${rubro === 'yates' ? '' : `,${pre}slug,${pre}zipcodes`})`);
    const ids = servicios.map(s => s.id).filter(id => UUID.test(id));
    const desde = new Date(Date.now() - 180 * 86400000).toISOString();
    const reservas = ids.length ? await sb(`service_bookings?service_id=in.(${ids.join(',')})&fecha_hora=gte.${encodeURIComponent(desde)}&status=in.(Pendiente,Confirmado,Bloqueado,Rechazado)&select=service_id,fecha_hora,duracion_min,status`) : [];
    const provs = Array.from(new Set(servicios.map(s => s.provider_id).filter(id => UUID.test(id))));
    const conds = provs.length ? await sb(`conductors?id=in.(${provs.join(',')})&select=id,verification_status`) : [];
    const verificado = {}; conds.forEach(c => { verificado[c.id] = c.verification_status === 'verificado' || c.verification_status === 'verified'; });
    // Ofertas vigentes del rubro (si la tabla aún no existe, no hay ofertas)
    let ofertas = [];
    try { ofertas = await sb(`offers?rubro=eq.${tipo}&activo=eq.true&hasta=gte.${hoyISO}&select=company_id,service_id,porcentaje,hasta`); } catch (e) { ofertas = []; }
    const ofertaDe = (companyId, serviceId) => {
      let mejor = null;
      (ofertas || []).forEach(o => {
        if (o.company_id !== companyId || (o.service_id && o.service_id !== serviceId)) return;
        if (!(o.porcentaje >= 1 && o.porcentaje <= 50)) return;
        if (!mejor || o.porcentaje > mejor.porcentaje) mejor = { porcentaje: o.porcentaje, hasta: o.hasta };
      });
      return mejor;
    };
    const conDescuento = (precio, of) => (precio > 0 && of) ? Math.round(precio * (100 - of.porcentaje)) / 100 : precio;
    const ahora = Date.now();
    const porServicio = {};
    reservas.forEach(r => { (porServicio[r.service_id] = porServicio[r.service_id] || []).push(r); });
    const ocupadasDe = (lista) => lista.filter(r => r.status !== 'Rechazado' && Date.parse(r.fecha_hora) >= ahora - 86400000);
    const contar = (lista) => ({
      realizados: lista.filter(r => r.status === 'Confirmado' && Date.parse(r.fecha_hora) < ahora).length,
      rechazos: lista.filter(r => r.status === 'Rechazado').length
    });

    let items = [];
    if (rubro === 'yates') {
      servicios.forEach(s => {
        const a = s.atributos_json || {}; const c = s.companies || {};
        if (!s.slug) return;
        if (personas && Number(a.capacidad) && Number(a.capacidad) < personas) return;
        const lista = porServicio[s.id] || [];
        const ocup = ocupadasDe(lista);
        const libreDia = (iso) => !ocup.some(o => diaMiami(new Date(o.fecha_hora)) === iso);
        if (fecha && !libreDia(fecha)) return;
        const fotos = Array.isArray(a.fotos) ? a.fotos : [];
        const k = contar(lista);
        const ofY = ofertaDe(s.company_id, s.id);
        const desdeY = precioDesde(s, rubro);
        const p = puntaje({ ...k, logo: c.yacht_logo_url, descripcion: c.yacht_description || a.descripcion, fotos: fotos.length >= 3, verificado: verificado[s.provider_id], prontoLibre: libreDia(hoyISO) || libreDia(manana), creado: c.created_at || s.created_at, hoyISO });
        items.push({
          id: s.id, url: '/bote/' + encodeURIComponent(s.slug) + (fecha ? '?fecha=' + fecha + '&turno=manana' : ''),
          nombre: a.nombre_bote || s.nombre, empresa: c.yacht_business_name || '', logo: c.yacht_logo_url || '',
          foto: fotos[0] || '', fotos: fotos.length, detalle: [a.marca_modelo, a.capacidad ? a.capacidad + ' personas' : '', a.marina].filter(Boolean),
          capacidad: Number(a.capacidad) || null, marina: a.marina || '', precio: conDescuento(desdeY, ofY), precio_original: ofY ? desdeY : null, oferta: ofY, unidad: 'hora',
          verificado: !!verificado[s.provider_id], nuevo: p.nuevo, libreHoy: libreDia(hoyISO), puntaje: p.total, _r: rotacion(s.id, hoyISO)
        });
      });
    } else {
      const porEmpresa = {};
      servicios.forEach(s => { const c = s.companies; if (!c || !c[pre + 'slug']) return; (porEmpresa[c.id] = porEmpresa[c.id] || { c, servicios: [] }).servicios.push(s); });
      Object.values(porEmpresa).forEach(({ c, servicios: svcs }) => {
        const zonas = zipsDe(c[pre + 'zipcodes']);
        if (zip && q.vista !== 'zonas' && zonas.length && !zonas.includes(zip)) return;
        const precios = svcs.map(s => precioDesde(s, rubro, opcion)).filter(v => v > 0);
        if (opcion && !precios.length) return;
        const ofertasSvc = svcs.map(s => ({ of: ofertaDe(c.id, s.id), precio: precioDesde(s, rubro, opcion) })).filter(x => x.precio > 0);
        const ofE = ofertasSvc.reduce((m, x) => (x.of && (!m || x.of.porcentaje > m.porcentaje)) ? x.of : m, null);
        const preciosFinales = ofertasSvc.map(x => conDescuento(x.precio, x.of));
        const lista = svcs.flatMap(s => porServicio[s.id] || []);
        const ocup = ocupadasDe(lista);
        if (fecha && !tieneEspacio(svcs, ocup, fecha)) return;
        const k = contar(lista);
        const p = puntaje({ ...k, logo: c[pre + 'logo_url'], descripcion: c[pre + 'description'], fotos: svcs.length > 0, verificado: verificado[c.owner_conductor_id] || svcs.some(s => verificado[s.provider_id]), prontoLibre: tieneEspacio(svcs, ocup, hoyISO) || tieneEspacio(svcs, ocup, manana), creado: c.created_at, hoyISO });
        const params = new URLSearchParams();
        if (zip) params.set('zip', zip); if (fecha) params.set('fecha', fecha);
        if (opcion) params.set(rubro === 'carwash' ? 'cat' : 'tam', opcion);
        items.push({
          id: c.id, url: '/' + rubro + '/' + encodeURIComponent(c[pre + 'slug']) + (params.toString() ? '?' + params : ''),
          nombre: c[pre + 'business_name'] || '', logo: c[pre + 'logo_url'] || '', descripcion: c[pre + 'description'] || '',
          servicios: svcs.map(s => s.nombre).filter(Boolean).slice(0, 4), zonas: zonas.slice(0, 6), zonasTotal: zonas.length,
          precio: preciosFinales.length ? Math.min(...preciosFinales) : null, precio_original: ofE && precios.length ? Math.min(...precios) : null, oferta: ofE, verificado: !!p && !!(verificado[c.owner_conductor_id] || svcs.some(s => verificado[s.provider_id])),
          nuevo: p.nuevo, libreHoy: tieneEspacio(svcs, ocup, hoyISO), puntaje: p.total, _r: rotacion(c.id, hoyISO), _zonasTodas: zonas
        });
      });
    }

    if (q.vista === 'zonas' && rubro !== 'yates') {
      const cuenta = {};
      items.forEach(it => (it._zonasTodas || []).forEach(z => { cuenta[z] = (cuenta[z] || 0) + 1; }));
      const zonas = Object.keys(cuenta).sort().map(z => ({ zip: z, negocios: cuenta[z] }));
      return json(200, { rubro, zonas, todaElArea: items.filter(it => !(it._zonasTodas || []).length).length }, true);
    }
    items.sort((x, y) => (y.puntaje - x.puntaje) || (y._r - x._r));
    const total = items.length;
    const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
    const pagina = Math.min(page, paginas);
    const visibles = items.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map(({ _r, _zonasTodas, ...x }) => x);
    return json(200, { rubro, zip, fecha, total, pagina, paginas, porPagina: POR_PAGINA, items: visibles }, true);
  } catch (e) {
    console.log('marketplace error:', e && e.message);
    return json(500, { error: 'No se pudo cargar la lista' });
  }
};

// Exportadas para pruebas.
exports._puntaje = puntaje;
exports._tieneEspacio = tieneEspacio;
