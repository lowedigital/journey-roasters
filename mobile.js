/*
 * Journey Roasters â€” phone behaviour (pairs with mobile.css).
 * Everything here only switches on at 700px wide or less; on a computer the
 * page behaves exactly as before.
 */
(function () {
  var mq = window.matchMedia('(max-width:700px)');
  var tabbar = null, carousels = [], built = false;

  var ICONS = {
    home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1v-9z"/>',
    shop: '<path d="M5 9h14l-1.2 9a2 2 0 0 1-2 1.7H8.2a2 2 0 0 1-2-1.7L5 9z"/><path d="M8 9V8a4 4 0 0 1 8 0v1"/>',
    story: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.4 7-5.4s6.2 1.8 7 5.4"/>',
    cart: '<path d="M3 4h2.4l2 11h10.2l1.8-8H6.4"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="17" cy="19" r="1.3"/>'
  };
  function icon(n) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[n] + '</svg>'; }

  function onPage(name) {
    var p = location.pathname.replace(/\/index\.html$/, '/');
    if (name === 'home') return p === '/' || p === '';
    if (name === 'shop') return /shop|journey-roast|first-light|outofstock/.test(p);
    return false;
  }

  function buildTabbar() {
    tabbar = document.createElement('nav');
    tabbar.className = 'tabbar'; tabbar.setAttribute('aria-label', 'Main');
    tabbar.innerHTML =
      '<a href="/"' + (onPage('home') ? ' class="is-active" aria-current="page"' : '') + '>' + icon('home') + 'Home</a>' +
      '<a href="shop.html"' + (onPage('shop') ? ' class="is-active" aria-current="page"' : '') + '>' + icon('shop') + 'Shop</a>' +
      '<a href="/#our-story" data-tab-story>' + icon('story') + 'Story</a>' +
      '<button type="button" data-cart-open aria-label="Open cart">' + icon('cart') + 'Cart<span data-cart-count hidden>0</span></button>';
    document.body.appendChild(tabbar);
    // let cart.js refresh the count it just got a new badge
    try { window.dispatchEvent(new CustomEvent('jr:cart')); } catch (e) {}
    if (window.JRCart) {
      var n = JRCart.count(), b = tabbar.querySelector('[data-cart-count]');
      b.textContent = n; b.hidden = n === 0;
    }
  }

  /* ---------- swipeable rows with dots ---------- */
  function addCarousel(el, onMove) {
    if (!el || el.__m) return; el.__m = true;
    var dots = document.createElement('div'); dots.className = 'm-dots'; dots.hidden = true; dots.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < el.children.length; i++) dots.appendChild(document.createElement('i'));
    el.parentNode.insertBefore(dots, el.nextSibling);
    var rec = { el: el, dots: dots };
    function update() {
      var mid = el.scrollLeft + el.clientWidth / 2, best = 0, bd = 1e9;
      for (var i = 0; i < el.children.length; i++) {
        var c = el.children[i], d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
        if (d < bd) { bd = d; best = i; }
      }
      // at the very start/end the nearest card may not be centred; clamp for tidy dots
      if (el.scrollLeft <= 4) best = 0;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) best = el.children.length - 1;
      for (var j = 0; j < dots.children.length; j++) dots.children[j].className = j === best ? 'on' : '';
      if (onMove) onMove(best);
    }
    el.addEventListener('scroll', function () { window.requestAnimationFrame(update); }, { passive: true });
    rec.update = update; carousels.push(rec); update();
  }

  /* ---------- story cards: progress bar ---------- */
  function setupStory() {
    var track = document.getElementById('mStoryTrack'); if (!track) return;
    var bar = track.parentNode.querySelector('.m-story-bar');
    if (bar && !bar.children.length) for (var i = 0; i < track.children.length; i++) bar.appendChild(document.createElement('i'));
    addCarousel(track, function (idx) {
      if (!bar) return;
      for (var i = 0; i < bar.children.length; i++) bar.children[i].className = i < idx ? 'done' : i === idx ? 'on' : '';
    });
  }

  /* ---------- brewing tabs ---------- */
  function setupBrewing() {
    var grid = document.querySelector('.brew-grid'); if (!grid || grid.__m) return; grid.__m = true;
    var cards = grid.querySelectorAll('.brew-card');
    var tabs = document.createElement('div'); tabs.className = 'm-tabs'; tabs.setAttribute('role', 'tablist');
    [].forEach.call(cards, function (card, i) {
      var b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab');
      b.textContent = card.querySelector('h3').textContent;
      b.addEventListener('click', function () { select(i); });
      tabs.appendChild(b);
    });
    function select(i) {
      [].forEach.call(cards, function (c, k) { c.classList.toggle('is-on', k === i); tabs.children[k].classList.toggle('on', k === i); tabs.children[k].setAttribute('aria-selected', k === i); });
    }
    grid.parentNode.insertBefore(tabs, grid); select(0);
    tabs.className = 'm-tabs'; // shown only by mobile.css rules
  }

  /* ---------- product page helpers ---------- */
  function setupProduct() {
    var gm = document.getElementById('galleryMain');
    if (gm && !gm.__m) {
      gm.__m = true; var x0 = null;
      gm.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
      gm.addEventListener('touchend', function (e) {
        if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null;
        if (Math.abs(dx) < 40) return;
        var thumbs = [].slice.call(document.querySelectorAll('.gallery-thumb')).filter(function (t) { return t.style.display !== 'none'; });
        var cur = thumbs.findIndex(function (t) { return t.classList.contains('is-active'); });
        var next = cur + (dx < 0 ? 1 : -1);
        if (next >= 0 && next < thumbs.length) thumbs[next].click();
      }, { passive: true });
    }
    var d = document.querySelector('.product-desc');
    if (d && !d.__m && d.textContent.length > 170) {
      d.__m = true; d.classList.add('m-clamp');
      var b = document.createElement('button'); b.type = 'button'; b.className = 'm-more'; b.textContent = 'Read more'; b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', function () { var o = d.classList.toggle('m-clamp'); b.textContent = o ? 'Read more' : 'Show less'; b.setAttribute('aria-expanded', String(!o)); });
      d.parentNode.insertBefore(b, d.nextSibling);
    }
    var info = document.querySelector('.info-grid'); if (info) addCarousel(info);
  }

  /* ---------- apply / un-apply on resize ---------- */
  function rewriteStoryLinks(m) {
    [].forEach.call(document.querySelectorAll('a[href$="#story"]'), function (a) {
      if (m) { if (!a.getAttribute('data-orig')) a.setAttribute('data-orig', a.getAttribute('href')); a.setAttribute('href', a.getAttribute('href').replace('#story', '#our-story')); }
      else if (a.getAttribute('data-orig')) a.setAttribute('href', a.getAttribute('data-orig'));
    });
  }

  function apply() {
    var m = mq.matches;
    document.documentElement.classList.toggle('is-mobile', m);
    if (m && !built) {
      built = true; buildTabbar(); setupStory(); setupBrewing(); setupProduct();
      addCarousel(document.querySelector('.coffee-grid')); addCarousel(document.querySelector('.reviews-grid'));
    }
    if (tabbar) tabbar.hidden = !m;
    carousels.forEach(function (c) { c.dots.hidden = !m; if (m) c.update(); });
    [].forEach.call(document.querySelectorAll('.m-tabs,.m-more'), function (e) { e.hidden = !m; });
    rewriteStoryLinks(m);
  }

  function start() {
    apply();
    (mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply));
    // cart.js builds its badges after this; keep the tab-bar count in sync
    window.addEventListener('jr:cart', function (e) {
      if (!tabbar) return; var n = window.JRCart ? JRCart.count() : 0, b = tabbar.querySelector('[data-cart-count]');
      b.textContent = n; b.hidden = n === 0;
    });
    // landing on /#our-story from another page: the target exists only once the page has laid out
    if (mq.matches && location.hash === '#our-story') setTimeout(function () { var s = document.getElementById('our-story'); if (s) s.scrollIntoView(); }, 60);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
