/* Store adapter: Victory Online. The site's search shows live results under the search box; the adapter
   types there like a shopper, reads the result rows, and presses their "הוספה לסל" / "+" buttons. */
(function () {
  'use strict';
  var M = window.FCMatch;
  var ROW = '[data-role="search-result"]';
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rows() { return Array.prototype.filter.call(document.querySelectorAll(ROW), function (r) { return r.offsetParent; }); }
  function signature() { return rows().map(function (r) { return r.getAttribute('data-product-id'); }).join(','); }
  function money(text) { var m = String(text || '').match(/₪\s*([\d.]+)/); return m ? Number(m[1]) : 0; }

  function parseRows() {
    var seen = {}, out = [];
    rows().forEach(function (r) {
      var id = r.getAttribute('data-product-id'); if (!id || seen[id]) return; seen[id] = 1;
      var nameEl = r.querySelector('p');
      var promoBtn = Array.prototype.find.call(r.querySelectorAll('button'), function (b) { return /ב-?₪/.test(b.textContent); });
      out.push({
        code: id,
        name: (nameEl ? nameEl.textContent : '').trim(),
        price: money(r.innerText),
        method: 'BY_UNIT',
        purchasable: true,
        promo: M.parsePromo(promoBtn && promoBtn.textContent),
        out: !r.querySelector('button[aria-label="הוספה לסל"], button[data-action="quantity-increase"]')
      });
    });
    return out;
  }

  function runSearch(term) {
    var input = document.querySelector('input[placeholder="חיפוש מוצר"]');
    if (!input) return Promise.resolve(false);
    var before = signature();
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; // React-controlled input
    input.focus();
    setter.call(input, term);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    var tries = 0;
    return (function wait() {
      return sleep(300).then(function () {
        var now = signature();
        if (now && now !== before) return sleep(400).then(function () { return true; });
        if (++tries > 30) return !!now;
        return wait();
      });
    })();
  }

  window.FCStore = {
    id: 'victory',
    name: 'ויקטורי',
    search: function (term) {
      return runSearch(term).then(function (ok) { return ok ? parseRows() : []; });
    },
    add: function (opt, qty) {
      return runSearch(opt.searchTerm || opt.name).then(function () {
        var sel = ROW + '[data-product-id="' + opt.code + '"]';
        var row = document.querySelector(sel);
        if (!row) return false;
        var addBtn = row.querySelector('button[aria-label="הוספה לסל"]');
        if (addBtn) addBtn.click();
        var tries = 0;
        return (function waitPlus() { // the site may first ask for a delivery area — the shopper answers it
          return sleep(500).then(function () {
            var plus = document.querySelector(sel + ' button[data-action="quantity-increase"]');
            if (plus) {
              var chain = Promise.resolve();
              for (var i = 1; i < qty; i++) chain = chain.then(function () {
                var p = document.querySelector(sel + ' button[data-action="quantity-increase"]');
                if (p) p.click();
                return sleep(500);
              });
              return chain.then(function () { return true; });
            }
            if (++tries > 120) return false;
            return waitPlus();
          });
        })();
      });
    },
    refresh: function () {}
  };
})();
