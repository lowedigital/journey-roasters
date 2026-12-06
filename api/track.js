/**
 * POST /api/track   { event, path, coffee?, size?, grind?, qty? }
 *
 * Records one anonymous storefront event (page view, product view, add to
 * cart, checkout started) in Supabase. Always answers 204 quickly and never
 * breaks the shop: if analytics isn't configured or Supabase hiccups, the
 * visitor never notices.
 *
 * Needs (Vercel env vars): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Optional: TRACK_SALT (any random text; makes the daily visitor hash private)
 */
const { COFFEES, SIZES, GRINDS, readJson, visitorHash, isBot, insertEvents } = require('./_lib');

const BROWSER_EVENTS = ['page_view', 'product_view', 'add_to_cart', 'begin_checkout'];
const PATHS = new Set(['/', '/index.html', '/shop.html', '/journey-roast.html', '/first-light.html', '/outofstock.html', '/thank-you.html']);

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (isBot(req)) return res.status(204).end();

  try {
    const b = await readJson(req);
    if (!BROWSER_EVENTS.includes(b.event)) return res.status(204).end();

    const path = typeof b.path === 'string' ? b.path.split('?')[0].slice(0, 80) : null;
    const row = {
      event: b.event,
      path: path && PATHS.has(path) ? path : null,
      visitor: visitorHash(req),
      coffee: COFFEES.includes(b.coffee) ? b.coffee : null,
      size: SIZES.includes(b.size) ? b.size : null,
      grind: GRINDS.includes(b.grind) ? b.grind : null,
      qty: Number.isInteger(b.qty) && b.qty > 0 && b.qty <= 50 ? b.qty : null,
    };
    await insertEvents([row]);
  } catch (err) {
    console.error('track failed:', err && err.message);
  }
  return res.status(204).end();
};
