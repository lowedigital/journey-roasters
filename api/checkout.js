/**
 * POST /api/checkout   { items: [{ coffee, size, grind, qty }], delivery?: 'ship' | 'pickup' }
 * GET  /api/checkout   -> { pickup: true|false }  (is local pickup set up?)
 *   -> { url }  (a Stripe Checkout page holding the whole cart)
 *
 * Needs (Vercel env vars):
 *   STRIPE_SECRET_KEY               your Stripe secret key (sk_live_... / sk_test_...)
 * Optional:
 *   STRIPE_SHIPPING_RATE_FREE       Stripe Shipping Rate id (shr_...) used when the cart is at/over the free-shipping amount
 *   STRIPE_SHIPPING_RATE_STANDARD   Stripe Shipping Rate id (shr_...) used for smaller carts
 *   STRIPE_SHIPPING_RATE_PICKUP     Stripe Shipping Rate id (shr_...) for local porch pickup, offered as a second choice
 *   FREE_SHIPPING_MIN_CENTS         default 4000 ($40.00)
 *   CHECKOUT_COLLECT_SHIPPING       set to "false" to skip the shipping-address step (e.g. local pickup only)
 *   SITE_URL                        default https://www.journeyroasting.com
 *
 * Prices: the function looks up the real Stripe Price behind each existing
 * Payment Link. If that lookup fails, it falls back to the amounts in
 * api/_catalog.js so the cart still works.
 */
const { CATALOG } = require('./_catalog');
const { COFFEES, SIZES, GRINDS, siteUrl, readJson } = require('./_lib');

const STRIPE = () => (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, '');
const TTL_MS = 6 * 60 * 60 * 1000;
let priceCache = { at: 0, map: null };

async function stripeGet(path) {
  const r = await fetch(`${STRIPE()}${path}`, {
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Stripe GET ${path} -> ${r.status}`);
  return r.json();
}

// key -> { priceId, amount }  (only for bags whose Stripe price could be found)
async function resolvePrices() {
  if (priceCache.map && Date.now() - priceCache.at < TTL_MS) return priceCache.map;
  const links = [];
  let after = '';
  for (let page = 0; page < 5; page++) {
    const data = await stripeGet(`/v1/payment_links?limit=100${after ? `&starting_after=${after}` : ''}`);
    links.push(...data.data);
    if (!data.has_more) break;
    after = data.data[data.data.length - 1].id;
  }
  const map = {};
  await Promise.all(Object.entries(CATALOG).map(async ([key, item]) => {
    const link = links.find((l) => typeof l.url === 'string' && l.url.endsWith('/' + item.link));
    if (!link) return;
    const li = await stripeGet(`/v1/payment_links/${link.id}/line_items?limit=1`);
    const price = li.data && li.data[0] && li.data[0].price;
    if (price && price.id && Number.isInteger(price.unit_amount)) {
      map[key] = { priceId: price.id, amount: price.unit_amount };
      if (price.unit_amount !== item.amount) {
        console.warn(`Price differs from site for ${key}: Stripe ${price.unit_amount} vs site ${item.amount}`);
      }
    }
  }));
  priceCache = { at: Date.now(), map };
  return map;
}

function validate(items) {
  if (!Array.isArray(items) || !items.length || items.length > 20) return null;
  const merged = new Map();
  for (const it of items) {
    if (!it || !COFFEES.includes(it.coffee) || !SIZES.includes(it.size) || !GRINDS.includes(it.grind)) return null;
    const qty = Number(it.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return null;
    const key = `${it.coffee}|${it.size}|${it.grind}`;
    merged.set(key, Math.min(20, (merged.get(key) || 0) + qty));
  }
  return [...merged.entries()].map(([key, qty]) => ({ key, qty }));
}

function form(params) {
  const body = new URLSearchParams();
  for (const [k, v] of params) body.append(k, String(v));
  return body;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // The cart asks what delivery choices exist (so it only shows pickup when it is set up).
  if (req.method === 'GET') return res.status(200).json({ pickup: !!process.env.STRIPE_SHIPPING_RATE_PICKUP });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });
  if (!process.env.STRIPE_SECRET_KEY) return res.status(503).json({ error: 'checkout_not_configured' });

  let lines, pickup = false;
  try {
    const body = await readJson(req);
    lines = validate(body.items);
    pickup = body.delivery === 'pickup';
  } catch (e) { lines = null; }
  if (!lines) return res.status(400).json({ error: 'invalid_cart' });
  if (pickup && !process.env.STRIPE_SHIPPING_RATE_PICKUP) return res.status(400).json({ error: 'pickup_unavailable' });

  let prices = {};
  try { prices = await resolvePrices(); } catch (err) {
    console.error('price lookup failed, using fallback amounts:', err && err.message);
  }

  const params = [
    ['mode', 'payment'],
    ['success_url', `${siteUrl()}/thank-you.html?session_id={CHECKOUT_SESSION_ID}`],
    ['cancel_url', `${siteUrl()}/shop.html`],
    ['metadata[source]', 'website_cart'],
  ];
  let subtotal = 0;
  lines.forEach(({ key, qty }, i) => {
    const item = CATALOG[key];
    const resolved = prices[key];
    if (resolved) {
      params.push([`line_items[${i}][price]`, resolved.priceId]);
      subtotal += resolved.amount * qty;
    } else {
      params.push([`line_items[${i}][price_data][currency]`, 'usd']);
      params.push([`line_items[${i}][price_data][unit_amount]`, item.amount]);
      params.push([`line_items[${i}][price_data][product_data][name]`, item.name]);
      subtotal += item.amount * qty;
    }
    params.push([`line_items[${i}][quantity]`, qty]);
  });

  if (process.env.CHECKOUT_COLLECT_SHIPPING !== 'false' || pickup) {
    params.push(['shipping_address_collection[allowed_countries][0]', 'US']);
    if (pickup) {
      // The customer chose "local porch pickup" in the cart: offer only the pickup rate.
      params.push(['shipping_options[0][shipping_rate]', process.env.STRIPE_SHIPPING_RATE_PICKUP]);
      params.push(['custom_text[shipping_address][message]',
        'Local porch pickup near Danville, IN: enter your address so we can contact you. We\'ll email you to arrange the pickup.']);
    } else {
      const min = Number(process.env.FREE_SHIPPING_MIN_CENTS) || 4000;
      const rate = subtotal >= min ? process.env.STRIPE_SHIPPING_RATE_FREE : process.env.STRIPE_SHIPPING_RATE_STANDARD;
      if (rate) params.push(['shipping_options[0][shipping_rate]', rate]);
    }
  }

  try {
    const r = await fetch(`${STRIPE()}/v1/checkout/sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form(params),
      signal: AbortSignal.timeout(10000),
    });
    const data = await r.json();
    if (!r.ok || !data.url) throw new Error(`Stripe session ${r.status}: ${data && data.error && data.error.message}`);
    return res.status(200).json({ url: data.url });
  } catch (err) {
    console.error('checkout failed:', err && err.message);
    return res.status(502).json({ error: 'checkout_unavailable' });
  }
};
