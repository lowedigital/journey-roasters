/**
 * GET /api/stats   (header: x-stats-password)
 *   -> { days: [{ day, visitors, product_page_visitors, add_to_cart_events,
 *                 add_to_cart_visitors, checkouts_started, purchases, revenue_usd }] }
 *
 * Powers the private stats.html page. Needs: STATS_PASSWORD, SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY.
 */
const crypto = require('crypto');
const { supabase } = require('./_lib');

function same(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const expected = process.env.STATS_PASSWORD;
  const sb = supabase();
  if (!expected || !sb) return res.status(503).json({ error: 'stats_not_configured' });

  const given = req.headers['x-stats-password'] || '';
  if (!given || !same(given, expected)) {
    await new Promise((r) => setTimeout(r, 500)); // slows down password guessing
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    const r = await fetch(`${sb.url}/rest/v1/website_funnel_daily?select=*&order=day.desc&limit=120`, {
      headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    return res.status(200).json({ days: await r.json() });
  } catch (err) {
    console.error('stats failed:', err && err.message);
    return res.status(502).json({ error: 'stats_unavailable' });
  }
};
