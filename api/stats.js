/**
 * GET /api/stats   (header: x-stats-password)
 *   -> { days: [{ day, visitors, product_page_visitors, add_to_cart_events,
 *                 add_to_cart_visitors, checkouts_started, purchases, revenue_usd }] }
 *
 * Powers the private stats.html page. Needs: STATS_PASSWORD, SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY.
 */
const { supabase, sbHeaders, passwordOk } = require('./_lib');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const expected = process.env.STATS_PASSWORD;
  const sb = supabase();
  if (!expected || !sb) return res.status(503).json({ error: 'stats_not_configured' });

  if (!passwordOk(req)) {
    await new Promise((r) => setTimeout(r, 500)); // slows down password guessing
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    const r = await fetch(`${sb.url}/rest/v1/website_funnel_daily?select=*&order=day.desc&limit=120`, {
      headers: sbHeaders(sb.key),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    return res.status(200).json({ days: await r.json() });
  } catch (err) {
    console.error('stats failed:', err && err.message);
    return res.status(502).json({ error: 'stats_unavailable' });
  }
};
