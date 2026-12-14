/* Store adapter: Tiv Taam. The site is a single-page app, so the adapter uses the visible page the way
   a shopper does: types in the search box, reads the product cards, presses the card's add / "+" buttons. */
(function () {
  'use strict';
  var M = window.FCMatch;
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function cardId(card) { var m = (card.getAttribute('aria-labelledby') || '').match(/product_(\d+)_name/); return m ? m[1] : null; }
  function firstId() { var c = document.querySelector('sp-product'); return c ? cardId(c) : null; }

  function money(text) { var m = String(text || '').match(/₪\s*([\d.]+)/); return m ? Number(m[1]) : 0; }

  function parseCards() {
    var seen = {}, out = [];
    document.querySelectorAll('sp-product').forEach(function (c) {
      var id = cardId(c); if (!id || seen[id]) return; seen[id] = 1;
      var nameEl = document.getElementById('product_' + id + '_name');
      var tag = c.querySelector('.tag');
      var price = money(c.querySelector('.price') && c.querySelector('.price').textContent) ||
                  money(tag && tag.textContent); // "במבצע! ₪13.90" when only the sale price is shown
      out.push({
        code: id,
        name: (nameEl ? nameEl.textContent : '').replace(/\.\.\.$/, '').trim(),
        price: price,
        method: 'BY_UNIT',
        purchasable: true,
        promo: M.parsePromo(tag && tag.textContent),
        out: !c.querySelector('button.add-to-cart, button.plus')
      });
    });
    return out;
  }

  function runSearch(term) {
    var input = document.querySelector('input[type=search]');
    var btn = Array.prototype.find.call(document.querySelectorAll('button'), function (b) {
      return (b.getAttribute('aria-label') || b.textContent).trim() === 'חיפוש' || b.querySelector('img[alt="חיפוש"]');
    });
    if (!input || !btn) return Promise.resolve(false);
    var before = firstId();
    input.focus();
    input.value = term;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return sleep(400).then(function () {
      btn.click();
      var tries = 0;
      return (function wait() {
        return sleep(300).then(function () {
          var now = firstId();
          if (decodeURIComponent(location.pathname) === '/search/' + term && now && now !== before) return true;
          if (++tries > 30) return !!now; // same first result as before (e.g. repeated term) — still usable
          return wait();
        });
      })();
    });
  }

  window.FCStore = {
    id: 'tivtaam',
    name: 'טיב טעם',
    search: function (term) {
      return runSearch(term).then(function (ok) { return ok ? sleep(500).then(parseCards) : []; });
    },
    add: function (opt, qty) {
      return runSearch(opt.searchTerm || opt.name).then(function () { return sleep(500); }).then(function () {
        var card = document.querySelector('sp-product[aria-labelledby="product_' + opt.code + '_name"]');
        if (!card) return false;
        var addBtn = card.querySelector('button.add-to-cart');
        if (addBtn) addBtn.click();
        var tries = 0;
        return (function waitPlus() { // first add may open the site's "pickup or delivery" window — the shopper answers it
          return sleep(500).then(function () {
            var plus = card.querySelector('button.plus');
            if (plus) {
              var chain = Promise.resolve();
              for (var i = 1; i < qty; i++) chain = chain.then(function () { plus.click(); return sleep(450); });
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
