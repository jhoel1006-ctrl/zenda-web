// netlify/functions/public-config.js
// Entrega a las páginas la URL de Supabase y la llave PÚBLICA (publishable)
// del contexto actual: producción en zendaapp.app, pruebas en las vistas
// previas. Así ninguna página tiene escrita la URL de producción.
// Nunca devuelve la llave secreta.

exports.handler = async () => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return { statusCode: 500, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'Configuración pública incompleta' }) };
  }
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' },
    body: JSON.stringify({ supabaseUrl, publishableKey })
  };
};
