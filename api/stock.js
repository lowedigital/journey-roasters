/**
 * GET /api/stock
 *
 * Tells the website which coffees are in stock. It reads the on/off switches in
 * Supabase (table `website_stock_switch`, see supabase/website_stock_switch.sql),
 * which you flip on the private stats page (stats.html).
 *
 * The answer only ever contains true/false per coffee. If anything goes wrong
 * (not configured, Supabase down) it answers with an error, and the website
 * treats that as "everything is in stock", so a hiccup never closes the shop.
 *
 * Needs (Vercel env vars): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
const { COFFEES, supabase, sbHeaders } = require('./_lib');

module.exports = async function handler(req, res) {
  const sb = supabase();
  if (!sb) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'stock_not_configured' });
  }
  try {
    const r = await fetch(`${sb.url}/rest/v1/website_stock_switch?select=coffee,in_stock`, {
      headers: sbHeaders(sb.key),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error(`Supabase responded ${r.status}`);
    const rows = await r.json();

    const out = {};
    for (const coffee of COFFEES) {
      const row = rows.find((x) => x.coffee === coffee);
      // A missing row means "never switched off", so it stays in stock.
      out[coffee] = { inStock: row ? row.in_stock !== false : true };
    }
    // Short edge cache so a flipped switch reaches the site within seconds.
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
    return res.status(200).json(out);
  } catch (err) {
    console.error('stock lookup failed:', err && err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'stock_unavailable' });
  }
};
