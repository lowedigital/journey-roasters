/**
 * Private stock switches (used by stats.html). Header: x-stats-password
 *
 *   GET  /api/stock-admin                          -> { 'journey-roast': { inStock }, 'first-light': { inStock } }
 *   POST /api/stock-admin { coffee, inStock }      -> same shape, after saving
 *
 * Needs: STATS_PASSWORD, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
const { COFFEES, supabase, sbHeaders, passwordOk, readJson } = require('./_lib');

// Turn a failed Supabase answer into a short, plain reason the stats page can show.
async function fail(r, what) {
  let body = '';
  try { body = (await r.text()).slice(0, 300); } catch (e) {}
  let hint = 'unknown';
  if (r.status === 404 || /PGRST205|42P01|does not exist|schema cache/i.test(body)) hint = 'table_missing';
  else if (/42501|permission denied/i.test(body)) hint = 'no_permission';
  else if (r.status === 401 || r.status === 403 || /Invalid API key|JWT/i.test(body)) hint = 'key_rejected';
  const e = new Error(`${what} ${r.status} ${body}`);
  e.hint = hint; e.status = r.status;
  return e;
}

async function readAll(sb) {
  const r = await fetch(`${sb.url}/rest/v1/website_stock_switch?select=coffee,in_stock`, {
    headers: sbHeaders(sb.key), signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw await fail(r, 'Supabase read');
  const rows = await r.json();
  const out = {};
  for (const c of COFFEES) { const row = rows.find((x) => x.coffee === c); out[c] = { inStock: row ? row.in_stock !== false : true }; }
  return out;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const sb = supabase();
  if (!process.env.STATS_PASSWORD || !sb) return res.status(503).json({ error: 'not_configured' });
  if (!passwordOk(req)) {
    await new Promise((r) => setTimeout(r, 500)); // slows down password guessing
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    if (req.method === 'POST') {
      const b = await readJson(req);
      if (!COFFEES.includes(b.coffee) || typeof b.inStock !== 'boolean') return res.status(400).json({ error: 'invalid' });
      const r = await fetch(`${sb.url}/rest/v1/website_stock_switch?on_conflict=coffee`, {
        method: 'POST',
        headers: sbHeaders(sb.key, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify([{ coffee: b.coffee, in_stock: b.inStock, updated_at: new Date().toISOString() }]),
        signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) throw await fail(r, 'Supabase write');
    } else if (req.method !== 'GET') {
      return res.status(405).json({ error: 'method_not_allowed' });
    }
    return res.status(200).json(await readAll(sb));
  } catch (err) {
    console.error('stock-admin failed:', err && err.message);
    const cause = err && err.cause && (err.cause.code || err.cause.message) ? ` (${err.cause.code || err.cause.message})` : '';
    // Only the signed-in admin sees this; it never contains keys, just what Supabase answered.
    return res.status(502).json({ error: 'unavailable', hint: (err && err.hint) || 'unknown', detail: String((err && err.message) || err).slice(0, 240) + cause });
  }
};
