// netlify/functions/address-suggest.js
// Sugerencias de dirección para la página pública (Google Places), sin exponer
// la llave de Google en el navegador. La llave vive en la variable de Netlify
// GOOGLE_MAPS_KEY.
//
// GET ?q=texto&session=ID        -> { sugerencias: [{ texto, place_id }] }
// GET ?place_id=ID&session=ID    -> { direccion, zip }
// "session" agrupa las búsquedas de una misma dirección (Google lo cobra como una sola sesión).

const KEY = process.env.GOOGLE_MAPS_KEY;

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body)
});

const sesionValida = (s) => typeof s === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(s);

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') return json(405, { error: 'Method not allowed' });
  if (!KEY) return json(500, { error: 'GOOGLE_MAPS_KEY no configurada' });

  const q = event.queryStringParameters || {};
  const session = sesionValida(q.session) ? q.session : '';

  try {
    // 1) Detalle de una sugerencia elegida: dirección y código postal
    if (q.place_id) {
      if (!/^[A-Za-z0-9_-]{10,300}$/.test(q.place_id)) return json(400, { error: 'place_id inválido' });
      const url = 'https://maps.googleapis.com/maps/api/place/details/json'
        + '?place_id=' + encodeURIComponent(q.place_id)
        + '&fields=address_component,formatted_address&language=es'
        + (session ? '&sessiontoken=' + session : '')
        + '&key=' + KEY;
      const r = await fetch(url);
      const d = await r.json();
      if (d.status !== 'OK' || !d.result) return json(502, { error: 'No se pudo leer la dirección' });
      const comps = d.result.address_components || [];
      const tipo = (t) => comps.find(c => (c.types || []).includes(t));
      const zip = (tipo('postal_code') || {}).short_name || '';
      const numero = (tipo('street_number') || {}).long_name || '';
      const calle = (tipo('route') || {}).short_name || '';
      const ciudad = (tipo('locality') || tipo('sublocality') || tipo('neighborhood') || {}).long_name || '';
      const estado = (tipo('administrative_area_level_1') || {}).short_name || '';
      const lineaCalle = [numero, calle].filter(Boolean).join(' ');
      const direccion = [lineaCalle, ciudad, estado].filter(Boolean).join(', ')
        || String(d.result.formatted_address || '').replace(/,\s*(USA|EE\. UU\.|Estados Unidos)$/i, '');
      return json(200, { direccion, zip: /^\d{5}$/.test(zip) ? zip : '' });
    }

    // 2) Sugerencias mientras el cliente escribe
    const texto = String(q.q || '').trim();
    if (texto.length < 3 || texto.length > 120) return json(200, { sugerencias: [] });
    const url = 'https://maps.googleapis.com/maps/api/place/autocomplete/json'
      + '?input=' + encodeURIComponent(texto)
      + '&types=address&components=country:us&language=es'
      // Prioriza el sur de Florida (centro en Miami, 80 km) sin excluir otras zonas
      + '&location=25.7617,-80.1918&radius=80000'
      + (session ? '&sessiontoken=' + session : '')
      + '&key=' + KEY;
    const r = await fetch(url);
    const d = await r.json();
    if (d.status !== 'OK' && d.status !== 'ZERO_RESULTS') {
      console.log('address-suggest', d.status, d.error_message || '');
      return json(502, { error: 'Búsqueda no disponible' });
    }
    const sugerencias = (d.predictions || []).slice(0, 5).map(p => ({
      texto: String(p.description || '').replace(/,\s*(USA|EE\. UU\.|Estados Unidos)$/i, ''),
      place_id: p.place_id
    }));
    return json(200, { sugerencias });
  } catch (e) {
    return json(500, { error: 'Búsqueda no disponible' });
  }
};
