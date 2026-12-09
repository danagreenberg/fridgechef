/* Runs in the Shufersal page itself (MAIN world) so it can use the site's own add-to-cart
   function — the same one the site's "+" button calls (CSRF, delivery area, etc. handled by the site).
   It only ADDS items. It never opens checkout and never pays. */
(function () {
  'use strict';
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (e.source !== window || !d || d.fc !== 'add') return;
    var reply = function (ok, error) { window.postMessage({ fc: 'add-result', id: d.id, ok: ok, error: error || null }, '*'); };
    var cart = window.miglog && window.miglog.cart;
    if (!cart || typeof cart.addToCart !== 'function') return reply(false, 'site_changed');
    try {
      var p = cart.addToCart(String(d.code), Number(d.qty) || 1, d.method || 'BY_UNIT', '');
      if (p && typeof p.then === 'function') p.then(function () { reply(true); }, function () { reply(false, 'rejected'); });
      else reply(true);
    } catch (err) {
      reply(false, 'exception');
    }
  });
  window.postMessage({ fc: 'page-ready', cart: !!(window.miglog && window.miglog.cart) }, '*');
})();
