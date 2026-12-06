/**
 * POST /api/stripe-webhook
 *
 * Stripe calls this every time a checkout is paid. We verify Stripe's
 * signature, then record one "purchase" row (amount + item count, no customer
 * details) so the website's numbers show real sales. Covers both the new cart
 * and the old Payment Links (the "Buy Now" buttons).
 *
 * Setup: Stripe Dashboard -> Developers -> Webhooks -> Add endpoint
 *   URL:    https://www.journeyroasting.com/api/stripe-webhook
 *   Events: checkout.session.completed
 * then copy its signing secret (whsec_...) into Vercel as STRIPE_WEBHOOK_SECRET.
 *
 * Needs: STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY (to count items),
 *        SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
const crypto = require('crypto');
const { insertEvents } = require('./_lib');

module.exports.config = { api: { bodyParser: false } };

function rawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function verify(raw, header, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = {};
  const sigs = [];
  for (const p of String(header).split(',')) {
    const i = p.indexOf('=');
    if (i < 0) continue;
    const k = p.slice(0, i).trim();
    const v = p.slice(i + 1).trim();
    if (k === 'v1') sigs.push(v); else parts[k] = v;
  }
  const t = Number(parts.t);
  if (!t || Math.abs(nowSec - t) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

async function countItems(sessionId) {
  try {
    const base = (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, '');
    const r = await fetch(`${base}/v1/checkout/sessions/${encodeURIComponent(sessionId)}/line_items?limit=100`, {
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!r.ok) return null;
    const d = await r.json();
    return d.data.reduce((n, li) => n + (li.quantity || 0), 0) || null;
  } catch (e) { return null; }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const raw = await rawBody(req);
  if (!verify(raw, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET)) {
    return res.status(400).json({ error: 'bad_signature' });
  }

  let event;
  try { event = JSON.parse(raw.toString('utf8')); } catch (e) { return res.status(400).end(); }

  if (event.type === 'checkout.session.completed') {
    const s = event.data && event.data.object;
    if (s && s.payment_status === 'paid') {
      try {
        await insertEvents([{
          event: 'purchase',
          source: s.payment_link ? 'payment_link' : 'cart',
          value_cents: Number.isInteger(s.amount_total) ? s.amount_total : null,
          qty: await countItems(s.id),
          stripe_session_id: s.id,
        }], { ignoreDuplicates: true });
      } catch (err) {
        console.error('purchase not recorded:', err && err.message);
        return res.status(500).json({ error: 'not_recorded' }); // Stripe will retry
      }
    }
  }
  return res.status(200).json({ received: true });
};
module.exports.verify = verify;
