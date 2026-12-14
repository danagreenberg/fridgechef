/* FridgeChef extension — product matching helpers (shared by the content script and tests).
   Picks the right product from a real store search: the store's own ranking is not enough
   (spike: "שמנת לבישול" returned oil first, "קוטג׳ 5%" returned 9% first). */
(function (root) {
  'use strict';

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[׳'`"״]/g, '')
      .replace(/[-־,.()|/]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function tokens(s) {
    return norm(s).split(' ').filter(function (t) { return t.length >= 2 || /\d/.test(t); });
  }

  function percents(s) {
    return (String(s).match(/\d+(?:\.\d+)?\s*%/g) || []).map(function (p) { return p.replace(/\s/g, ''); });
  }

  /** 0..1 — how well a store product name fits a shopping-list item. */
  function score(item, name) {
    var it = tokens(item);
    if (!it.length) return 0;
    var n = norm(name);
    var hit = it.filter(function (t) { return n.indexOf(t) > -1; }).length;
    var s = hit / it.length;
    var want = percents(item), has = percents(name);
    if (want.length && has.length && want.some(function (p) { return has.indexOf(p) < 0; })) s -= 0.5; // 5% ≠ 9%
    if (n.indexOf(it[0]) === 0) s += 0.1; // product type first: "שמנת ..." not "... ושמנת"
    return Math.max(0, Math.min(1, s));
  }

  /** "2 יח' ב- 22 ₪" → { qty: 2, price: 22 } */
  function parsePromo(text) {
    var t = String(text || '');
    var m = t.match(/(\d+)\s*(?:יח['׳]?\s*)?ב[-־]?\s*([\d.]+)\s*₪/) // Shufersal: "2 יח' ב- 22 ₪"
         || t.match(/(\d+)\s*(?:יח['׳]?\s*)?ב[-־]?\s*₪\s*([\d.]+)/);  // Tiv Taam: "2 ב-₪18.90"
    return m ? { qty: Number(m[1]), price: Number(m[2]) } : null;
  }

  /** Cost of qty units, applying an "N for X" promo when it fits (same rule as site/logic.js lineCost). */
  function lineCost(c, qty) {
    if (c.promo && qty >= c.promo.qty) {
      var packs = Math.floor(qty / c.promo.qty);
      return packs * c.promo.price + (qty - packs * c.promo.qty) * c.price;
    }
    return c.price * qty;
  }

  /**
   * Choose the product for one list item.
   * candidates: [{ code, name, price, promo, out, purchasable }]
   * Returns { best, options } — options are the good matches, cheapest first; best is null when none fits.
   */
  function pickBest(item, qty, candidates, minScore) {
    var min = minScore == null ? 0.6 : minScore;
    var q = qty > 0 ? qty : 1;
    var options = (candidates || [])
      .filter(function (c) { return !c.out && c.price > 0; })
      .map(function (c) { return Object.assign({}, c, { score: score(item, c.name), cost: Math.round(lineCost(c, q) * 100) / 100 }); })
      .filter(function (c) { return c.score >= min; })
      .sort(function (a, b) { return (b.score - a.score) || (a.cost - b.cost); });
    // among the equally good matches, the cheapest (incl. promo) wins
    var top = options.length ? options[0].score : 0;
    var best = options.filter(function (c) { return c.score === top; }).sort(function (a, b) { return a.cost - b.cost; })[0] || null;
    return { best: best, options: options.slice(0, 5) };
  }

  /** Parse a Shufersal search-results document into candidates (deduped by product code). */
  function parseSearch(doc) {
    var seen = {}, out = [];
    var els = doc.querySelectorAll('[data-product-code][data-product-name]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], code = el.getAttribute('data-product-code');
      if (seen[code]) continue;
      seen[code] = 1;
      var text = (el.textContent || '').replace(/\s+/g, ' ');
      out.push({
        code: code,
        name: el.getAttribute('data-product-name'),
        price: Number(el.getAttribute('data-product-price')) || 0,
        method: el.getAttribute('data-selling-method') || 'BY_UNIT',
        purchasable: el.getAttribute('data-product-purchasable') === 'true',
        promo: parsePromo(text),
        out: /outofstock/i.test(el.className) // the tile gets an out-of-stock class; the message div is always in the DOM
      });
    }
    return out;
  }

  var api = { norm: norm, tokens: tokens, score: score, parsePromo: parsePromo, lineCost: lineCost, pickBest: pickBest, parseSearch: parseSearch };
  root.FCMatch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
