/*
 * Journey Roasters — anonymous storefront analytics.
 * Sends page views and shopping steps to /api/track (stored in Supabase).
 * No cookies, no personal data. Skipped for Do Not Track / Global Privacy
 * Control, for bots (server side) and for you, if you visit any page once with
 * ?notrack=1 (undo with ?notrack=0) so your own clicks don't count.
 */
(function () {
  var PRODUCT_PAGES = { '/journey-roast.html': 'journey-roast', '/journey-roast': 'journey-roast',
                        '/first-light.html': 'first-light', '/first-light': 'first-light' };

  try {
    var m = /[?&]notrack=(\d)/.exec(location.search);
    if (m) { if (m[1] === '1') localStorage.setItem('jr-notrack', '1'); else localStorage.removeItem('jr-notrack'); }
  } catch (e) {}

  function disabled() {
    try { if (localStorage.getItem('jr-notrack')) return true; } catch (e) {}
    if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return true;
    return location.hostname === 'localhost';
  }

  function send(event, extra) {
    if (disabled()) return;
    var p = { event: event, path: location.pathname };
    for (var k in (extra || {})) p[k] = extra[k];
    try {
      var body = JSON.stringify(p);
      var sent = navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
      if (!sent) fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (e) {}
  }

  window.JRTrack = { event: send };

  send('page_view');
  var coffee = PRODUCT_PAGES[location.pathname];
  if (coffee) send('product_view', { coffee: coffee });
})();
