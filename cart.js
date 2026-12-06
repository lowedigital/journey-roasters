/*
 * Journey Roasters — shopping cart.
 *  - Cart lives in the visitor's browser (localStorage); nothing personal is stored.
 *  - "Checkout" asks /api/checkout for one Stripe Checkout page holding the whole cart.
 *  - If that function isn't set up yet and the cart is a single bag, it falls back to
 *    that bag's existing Stripe Payment Link, so people can always buy.
 * Pages use: JRCart.add({coffee,size,grind}), JRCart.open(), and any element with
 * [data-cart-count] (shows the item count) or [data-cart-open] (opens the cart).
 */
(function () {
  var KEY = 'jr-cart-v1';
  var FREE_SHIP = 4000; // cents — matches "Free shipping over $40" shown on the site
  var CONTACT = 'clowe2605@gmail.com';

  var COFFEES = {
    'journey-roast': { name: 'Journey Roast', sub: 'Brazil · Dark Roast', img: 'images/products/journey-roast/main.jpg', page: 'journey-roast.html' },
    'first-light':   { name: 'First Light',   sub: 'Colombia · Medium Roast', img: 'images/products/first-light/main.jpg', page: 'first-light.html' }
  };
  var PRICE = { '8oz': 1050, '1lb': 1800 };
  var SIZE = { '8oz': '8 oz', '1lb': '1 lb' };
  var GRIND = { whole: 'Whole Bean', ground: 'Ground' };
  var LINKS = { // existing Stripe Payment Links (single-bag fallback)
    'journey-roast|8oz|whole': 'https://buy.stripe.com/fZu7sM2ln9xS9rkesWfMA08',
    'journey-roast|8oz|ground': 'https://buy.stripe.com/aFadRa2lnfWg0UO4SmfMA0c',
    'journey-roast|1lb|whole': 'https://buy.stripe.com/9B6eVe9NPaBWfPIacGfMA09',
    'journey-roast|1lb|ground': 'https://buy.stripe.com/fZucN68JLeSccDw5WqfMA0d',
    'first-light|8oz|whole': 'https://buy.stripe.com/14A6oI7FH9xSeLEfx0fMA06',
    'first-light|8oz|ground': 'https://buy.stripe.com/dRm7sM4tv5hCdHA4SmfMA0a',
    'first-light|1lb|whole': 'https://buy.stripe.com/8x28wQ1hj11m9rk70ufMA07',
    'first-light|1lb|ground': 'https://buy.stripe.com/fZu7sM9NP7pKdHA1GafMA0b'
  };

  function money(c) { return '$' + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2)); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ---------- state ---------- */
  function load() {
    try {
      var raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      return (Array.isArray(raw) ? raw : []).filter(function (i) {
        return i && COFFEES[i.coffee] && PRICE[i.size] && GRIND[i.grind] && i.qty > 0;
      }).map(function (i) { return { coffee: i.coffee, size: i.size, grind: i.grind, qty: Math.min(20, i.qty | 0) }; });
    } catch (e) { return []; }
  }
  var items = load();
  var delivery = 'ship', pickupOk = false, pickupAsked = false;
  try { if (localStorage.getItem('jr-delivery') === 'pickup') delivery = 'pickup'; } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} changed(); }
  function count() { return items.reduce(function (n, i) { return n + i.qty; }, 0); }
  function subtotal() { return items.reduce(function (n, i) { return n + PRICE[i.size] * i.qty; }, 0); }
  function find(i) { for (var k = 0; k < items.length; k++) { var x = items[k]; if (x.coffee === i.coffee && x.size === i.size && x.grind === i.grind) return x; } return null; }

  function changed() {
    var n = count();
    [].forEach.call(document.querySelectorAll('[data-cart-count]'), function (el) {
      el.textContent = n; el.hidden = n === 0;
      el.setAttribute('aria-label', n + (n === 1 ? ' item' : ' items') + ' in cart');
    });
    render();
    try { window.dispatchEvent(new CustomEvent('jr:cart', { detail: { count: n } })); } catch (e) {}
  }

  /* ---------- UI ---------- */
  var root, panel, listEl, footEl, lastFocus;
  var CSS = '\
.jrc{position:fixed;inset:0;z-index:300;visibility:hidden;pointer-events:none}\
.jrc.is-open{visibility:visible;pointer-events:auto}\
.jrc-scrim{position:absolute;inset:0;background:rgba(15,15,15,.5);opacity:0;transition:opacity .3s ease}\
.jrc.is-open .jrc-scrim{opacity:1}\
.jrc-panel{position:absolute;top:0;right:0;bottom:0;width:min(440px,100%);background:#fff;color:#222;display:flex;flex-direction:column;transform:translateX(100%);transition:transform .35s cubic-bezier(.22,.61,.36,1);box-shadow:-12px 0 40px rgba(0,0,0,.15);font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;font-weight:400}\
.jrc.is-open .jrc-panel{transform:none}\
.jrc-head{display:flex;align-items:center;justify-content:space-between;padding:20px 24px;border-bottom:1px solid rgba(15,15,15,.08)}\
.jrc-head h2{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:26px;margin:0}\
.jrc-x{background:none;border:0;width:44px;height:44px;margin:-8px -10px -8px 0;font-size:28px;line-height:1;color:#222;cursor:pointer}\
.jrc-list{flex:1;overflow-y:auto;padding:8px 24px;-webkit-overflow-scrolling:touch}\
.jrc-item{display:grid;grid-template-columns:72px 1fr auto;gap:14px;padding:18px 0;border-bottom:1px solid rgba(15,15,15,.08)}\
.jrc-item img{width:72px;height:72px;object-fit:cover;border-radius:2px;background:#F6F3EE}\
.jrc-name{font-family:"Cormorant Garamond",serif;font-size:20px;line-height:1.15;color:#0F0F0F}\
.jrc-opt{font-size:12.5px;color:#6B6B63;margin-top:3px}\
.jrc-line{font-family:"Cormorant Garamond",serif;font-size:19px;text-align:right;color:#0F0F0F}\
.jrc-qty{display:inline-flex;align-items:center;border:1px solid rgba(15,15,15,.16);border-radius:2px;margin-top:10px}\
.jrc-qty button{background:none;border:0;width:40px;height:40px;font-size:18px;cursor:pointer;color:#222}\
.jrc-qty span{min-width:26px;text-align:center;font-size:14px}\
.jrc-rm{background:none;border:0;padding:0;margin-top:10px;font-size:12px;color:#6B6B63;text-decoration:underline;cursor:pointer;display:block;text-align:right;min-height:40px}\
.jrc-empty{padding:56px 8px;text-align:center;color:#6B6B63;font-size:15px;line-height:1.7}\
.jrc-empty a{display:inline-block;margin-top:18px}\
.jrc-foot{padding:18px 24px calc(20px + env(safe-area-inset-bottom));border-top:1px solid rgba(15,15,15,.08);background:#fff}\
.jrc-ship{font-size:12.5px;color:#6B6B63;margin-bottom:12px}\
.jrc-bar{height:4px;background:rgba(15,15,15,.08);border-radius:4px;margin-top:7px;overflow:hidden}\
.jrc-bar i{display:block;height:100%;background:#C7A25A;transition:width .35s ease}\
.jrc-sub{display:flex;justify-content:space-between;align-items:baseline;font-size:14px;color:#222}\
.jrc-sub strong{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:26px}\
.jrc-note{font-size:11.5px;color:#6B6B63;margin:6px 0 14px}\
.jrc-go{width:100%;min-height:50px;border:0;border-radius:2px;background:#C7A25A;color:#0F0F0F;font:500 12.5px Inter,sans-serif;letter-spacing:.13em;text-transform:uppercase;cursor:pointer}\
.jrc-go:disabled{opacity:.6;cursor:wait}\
.jrc-err{margin-top:12px;font-size:13px;color:#8a2d2d;line-height:1.5}\
.jrc-err a{text-decoration:underline}\
.jrc-del{border:0;margin:0 0 14px;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:8px}\
.jrc-del legend{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#6B6B63;margin-bottom:8px;padding:0}\
.jrc-del label{display:block;cursor:pointer;position:relative}\
.jrc-del input{position:absolute;opacity:0;pointer-events:none}\
.jrc-del label span{display:block;border:1px solid rgba(15,15,15,.16);border-radius:10px;padding:11px 12px;min-height:56px;font-size:13.5px;line-height:1.3}\
.jrc-del label span small{display:block;color:#6B6B63;font-size:11.5px;margin-top:2px}\
.jrc-del label.on span{border-color:#C7A25A;background:#F6F3EE}\
.jrc-del input:focus-visible + span{outline:2px solid #C7A25A;outline-offset:2px}\
.jrc :focus-visible{outline:2px solid #C7A25A;outline-offset:2px}\
.nav-cart{position:relative;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;background:none;border:0;color:inherit;cursor:pointer}\
.nav-cart svg{width:22px;height:22px}\
.nav-cart [data-cart-count]{position:absolute;top:3px;right:1px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#C7A25A;color:#0F0F0F;font:600 11px/18px Inter,sans-serif;text-align:center}\
@media(max-width:700px){\
.jrc-panel{top:auto;left:0;right:0;width:100%;max-height:88vh;height:88vh;border-radius:18px 18px 0 0;transform:translateY(100%);box-shadow:0 -12px 40px rgba(0,0,0,.2)}\
.jrc.is-open .jrc-panel{transform:none}\
.jrc-panel::before{content:"";width:40px;height:4px;border-radius:4px;background:rgba(15,15,15,.18);margin:10px auto 0}\
.jrc-head,.jrc-list,.jrc-foot{padding-left:20px;padding-right:20px}\
.nav-cart{display:none}}\
@media(prefers-reduced-motion:reduce){.jrc-scrim,.jrc-panel,.jrc-bar i{transition:none}}';

  function build() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    root = document.createElement('div');
    root.className = 'jrc'; root.id = 'jrCart';
    root.innerHTML = '<div class="jrc-scrim" data-cart-close></div>' +
      '<aside class="jrc-panel" role="dialog" aria-modal="true" aria-labelledby="jrcTitle" tabindex="-1">' +
      '<div class="jrc-head"><h2 id="jrcTitle">Your Cart</h2><button class="jrc-x" type="button" aria-label="Close cart" data-cart-close>&times;</button></div>' +
      '<div class="jrc-list" id="jrcList"></div><div class="jrc-foot" id="jrcFoot"></div></aside>';
    document.body.appendChild(root);
    panel = root.querySelector('.jrc-panel'); listEl = root.querySelector('#jrcList'); footEl = root.querySelector('#jrcFoot');

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest && t.closest('[data-cart-close]')) return close();
      var b = t.closest && t.closest('[data-act]'); if (!b) return;
      var it = items[+b.getAttribute('data-i')]; if (!it) return;
      var a = b.getAttribute('data-act');
      if (a === 'inc') it.qty = Math.min(20, it.qty + 1);
      else if (a === 'dec') it.qty = Math.max(0, it.qty - 1);
      else if (a === 'rm') it.qty = 0;
      items = items.filter(function (x) { return x.qty > 0; });
      save();
    });
    document.addEventListener('keydown', function (e) {
      if (!root.classList.contains('is-open')) return;
      if (e.key === 'Escape') close();
      if (e.key === 'Tab') { // keep focus inside the cart
        var f = panel.querySelectorAll('button,a[href],[tabindex]:not([tabindex="-1"])');
        if (!f.length) return; var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    document.addEventListener('click', function (e) {
      var o = e.target.closest && e.target.closest('[data-cart-open]');
      if (o) { e.preventDefault(); open(); }
    });

    // desktop nav cart button
    var navRight = document.querySelector('.site-nav .nav-right');
    if (navRight && !navRight.querySelector('.nav-cart')) {
      var btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'nav-cart'; btn.setAttribute('data-cart-open', ''); btn.setAttribute('aria-label', 'Open cart');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg><span data-cart-count hidden>0</span>';
      navRight.insertBefore(btn, navRight.firstChild);
    }
    changed();
  }

  function render() {
    if (!root) return;
    if (!items.length) {
      listEl.innerHTML = '<div class="jrc-empty">Your cart is empty.<br>Two roasts are waiting:<br><a class="jrc-go" style="display:inline-flex;align-items:center;justify-content:center;width:auto;padding:0 26px;text-decoration:none" href="shop.html">Shop Coffee</a></div>';
      footEl.innerHTML = ''; footEl.hidden = true; return;
    }
    footEl.hidden = false;
    listEl.innerHTML = items.map(function (it, i) {
      var c = COFFEES[it.coffee];
      return '<div class="jrc-item"><a href="' + c.page + '"><img src="' + c.img + '" alt="" width="72" height="72"></a>' +
        '<div><div class="jrc-name">' + esc(c.name) + '</div><div class="jrc-opt">' + SIZE[it.size] + ' · ' + GRIND[it.grind] + '</div>' +
        '<div class="jrc-qty"><button type="button" data-act="dec" data-i="' + i + '" aria-label="Decrease quantity of ' + esc(c.name) + '">&minus;</button><span aria-live="polite">' + it.qty + '</span><button type="button" data-act="inc" data-i="' + i + '" aria-label="Increase quantity of ' + esc(c.name) + '">+</button></div></div>' +
        '<div><div class="jrc-line">' + money(PRICE[it.size] * it.qty) + '</div><button type="button" class="jrc-rm" data-act="rm" data-i="' + i + '">Remove</button></div></div>';
    }).join('');
    var s = subtotal();
    if (!pickupOk && delivery === 'pickup') delivery = 'ship';
    var ship = delivery === 'pickup' ? 'Local porch pickup near Danville, IN. We’ll email you to arrange it.' :
      (s >= FREE_SHIP ? 'You’ve unlocked free shipping.' : 'Add ' + money(FREE_SHIP - s) + ' more for free shipping.');
    var bar = delivery === 'pickup' ? '' : '<div class="jrc-bar"><i style="width:' + Math.min(100, Math.round(s / FREE_SHIP * 100)) + '%"></i></div>';
    var choice = pickupOk ? '<fieldset class="jrc-del"><legend>How would you like to get it?</legend>' +
      '<label class="' + (delivery === 'ship' ? 'on' : '') + '"><input type="radio" name="jrcDel" value="ship"' + (delivery === 'ship' ? ' checked' : '') + '><span><b>Ship to me</b><small>Free over $40</small></span></label>' +
      '<label class="' + (delivery === 'pickup' ? 'on' : '') + '"><input type="radio" name="jrcDel" value="pickup"' + (delivery === 'pickup' ? ' checked' : '') + '><span><b>Local porch pickup</b><small>Near Danville, IN</small></span></label></fieldset>' : '';
    footEl.innerHTML = choice + '<div class="jrc-ship">' + ship + bar + '</div>' +
      '<div class="jrc-sub"><span>Subtotal</span><strong>' + money(s) + '</strong></div>' +
      '<p class="jrc-note">' + (delivery === 'pickup' ? 'The pickup fee is shown at checkout. ' : 'Shipping is shown at checkout. ') + 'You’ll review your full total on Stripe’s secure page before you pay.</p>' +
      '<button class="jrc-go" type="button" id="jrcGo">Checkout</button><div class="jrc-err" id="jrcErr" role="alert"></div>';
    footEl.querySelector('#jrcGo').addEventListener('click', checkout);
    [].forEach.call(footEl.querySelectorAll('input[name="jrcDel"]'), function (r) {
      r.addEventListener('change', function () {
        delivery = r.value; try { localStorage.setItem('jr-delivery', delivery); } catch (e) {}
        render();
      });
    });
  }

  function askPickup() {
    if (pickupAsked) return; pickupAsked = true;
    fetch('/api/checkout').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { pickupOk = !!(d && d.pickup); render(); }).catch(function () {});
  }

  function open() {
    if (!root) return;
    askPickup();
    lastFocus = document.activeElement;
    root.classList.add('is-open'); document.documentElement.style.overflow = 'hidden';
    panel.focus();
  }
  function close() {
    if (!root) return;
    root.classList.remove('is-open'); document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
  }

  function track(event, extra) { if (window.JRTrack) window.JRTrack.event(event, extra); }

  function checkout() {
    var btn = document.getElementById('jrcGo'), err = document.getElementById('jrcErr');
    btn.disabled = true; btn.textContent = 'Opening secure checkout…'; err.textContent = '';
    track('begin_checkout', { qty: count() });
    var go = function (url) { window.location.href = url; };
    var fail = function () {
      var only = delivery === 'ship' && items.length === 1 && items[0].qty === 1 ? LINKS[items[0].coffee + '|' + items[0].size + '|' + items[0].grind] : null;
      if (only) return go(only);
      btn.disabled = false; btn.textContent = 'Checkout';
      err.innerHTML = 'We couldn’t open checkout just now. Please try again, or email <a href="mailto:' + CONTACT + '">' + CONTACT + '</a> and we’ll sort your order out.';
    };
    fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items, delivery: delivery }) })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (d) { if (d && d.url) go(d.url); else fail(); })
      .catch(fail);
  }

  window.JRCart = {
    add: function (it) {
      var n = { coffee: it.coffee, size: it.size, grind: it.grind, qty: Math.max(1, it.qty | 0 || 1) };
      if (!COFFEES[n.coffee] || !PRICE[n.size] || !GRIND[n.grind]) return;
      var e = find(n); if (e) e.qty = Math.min(20, e.qty + n.qty); else items.push(n);
      save();
      track('add_to_cart', { coffee: n.coffee, size: n.size, grind: n.grind, qty: n.qty });
      open();
    },
    clear: function () { items = []; save(); },
    open: open, close: close, count: count, subtotal: subtotal
  };

  window.addEventListener('storage', function (e) { if (e.key === KEY) { items = load(); changed(); } });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
