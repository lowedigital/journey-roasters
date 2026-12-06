/**
 * What can be bought. Keep this in step with the site.
 *
 * `link` is the existing Stripe Payment Link for that exact bag. The checkout
 * function uses it to find the real Stripe Price for the bag, so Stripe stays
 * the source of truth for prices. `amount` (cents) is only the fallback used if
 * Stripe can't be asked, and what the cart on the website displays.
 */
const CATALOG = {
  'journey-roast|8oz|whole':  { name: 'Journey Roast — Brazil Dark Roast, 8 oz, Whole Bean', amount: 1050, link: 'fZu7sM2ln9xS9rkesWfMA08' },
  'journey-roast|8oz|ground': { name: 'Journey Roast — Brazil Dark Roast, 8 oz, Ground',     amount: 1050, link: 'aFadRa2lnfWg0UO4SmfMA0c' },
  'journey-roast|1lb|whole':  { name: 'Journey Roast — Brazil Dark Roast, 1 lb, Whole Bean', amount: 1800, link: '9B6eVe9NPaBWfPIacGfMA09' },
  'journey-roast|1lb|ground': { name: 'Journey Roast — Brazil Dark Roast, 1 lb, Ground',     amount: 1800, link: 'fZucN68JLeSccDw5WqfMA0d' },
  'first-light|8oz|whole':    { name: 'First Light — Colombia Medium Roast, 8 oz, Whole Bean', amount: 1050, link: '14A6oI7FH9xSeLEfx0fMA06' },
  'first-light|8oz|ground':   { name: 'First Light — Colombia Medium Roast, 8 oz, Ground',     amount: 1050, link: 'dRm7sM4tv5hCdHA4SmfMA0a' },
  'first-light|1lb|whole':    { name: 'First Light — Colombia Medium Roast, 1 lb, Whole Bean', amount: 1800, link: '8x28wQ1hj11m9rk70ufMA07' },
  'first-light|1lb|ground':   { name: 'First Light — Colombia Medium Roast, 1 lb, Ground',     amount: 1800, link: 'fZu7sM9NP7pKdHA1GafMA0b' },
};

module.exports = { CATALOG };
