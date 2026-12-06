/**
 * Shared helpers for the storefront functions.
 * (Files in /api that start with "_" are NOT exposed as URLs by Vercel.)
 */
const crypto = require('crypto');

const COFFEES = ['journey-roast', 'first-light'];
const SIZES = ['8oz', '1lb'];
const GRINDS = ['whole', 'ground'];

function siteUrl() {
  return (process.env.SITE_URL || 'https://www.journeyroasting.com').replace(/\/+$/, '');
}

function supabase() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

// Supabase's newer keys (sb_publishable_... / sb_secret_...) are not JWTs and belong in the
// `apikey` header only; older JWT-style keys are also sent as a Bearer token.
function sbHeaders(key, extra) {
  const h = Object.assign({ apikey: key }, extra || {});
  if (!/^sb_/.test(key)) h.Authorization = `Bearer ${key}`;
  return h;
}

// Constant-time check of the stats password sent in the x-stats-password header.
function passwordOk(req) {
  const expected = process.env.STATS_PASSWORD;
  const given = req.headers['x-stats-password'] || '';
  if (!expected || !given) return false;
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

async function readJson(req, limit = 20000) {
  // Vercel normally parses JSON bodies for us; handle a raw string/stream too.
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw && req.on) {
    raw = await new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c) => { data += c; if (data.length > limit) reject(new Error('too_large')); });
      req.on('end', () => resolve(data));
      req.on('error', reject);
    });
  }
  return raw ? JSON.parse(raw) : {};
}

// Anonymous per-day visitor id. Rotates every day and never stores the IP.
function visitorHash(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || (req.socket && req.socket.remoteAddress) || '';
  const ua = String(req.headers['user-agent'] || '');
  const day = new Date().toISOString().slice(0, 10);
  const salt = process.env.TRACK_SALT || 'journey-roasters';
  return crypto.createHash('sha256').update(`${salt}|${day}|${ip}|${ua}`).digest('hex').slice(0, 24);
}

function isBot(req) {
  const ua = String(req.headers['user-agent'] || '');
  return !ua || /bot|crawl|spider|slurp|headless|lighthouse|preview|monitor|curl|wget|python-requests/i.test(ua);
}

async function insertEvents(rows, { ignoreDuplicates = false } = {}) {
  const sb = supabase();
  if (!sb) throw new Error('analytics_not_configured');
  const qs = ignoreDuplicates ? '?on_conflict=stripe_session_id' : '';
  const r = await fetch(`${sb.url}/rest/v1/website_events${qs}`, {
    method: 'POST',
    headers: sbHeaders(sb.key, {
      'Content-Type': 'application/json',
      Prefer: ignoreDuplicates ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal',
    }),
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error(`Supabase insert ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

module.exports = { passwordOk, sbHeaders, COFFEES, SIZES, GRINDS, siteUrl, supabase, readJson, visitorHash, isBot, insertEvents };
