/* Store adapter: Shufersal Online. Search results are server-rendered, so we fetch them like the
   site's own search page; adding uses the site's own add-to-cart (via page-cart.js). */
(function () {
  'use strict';
  var M = window.FCMatch;
  window.FCStore = {
    id: 'shufersal',
    name: 'שופרסל אונליין',
    search: function (term) {
      return fetch('/online/he/search?text=' + encodeURIComponent(term), { credentials: 'include' })
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (html) { return M.parseSearch(new DOMParser().parseFromString(html, 'text/html')); })
        .catch(function () { return []; });
    },
    add: function (opt, qty) {
      return new Promise(function (resolve) {
        var id = Math.random().toString(36).slice(2), done = false;
        function on(e) {
          if (e.source !== window || !e.data || e.data.fc !== 'add-result' || e.data.id !== id) return;
          done = true; window.removeEventListener('message', on); resolve(e.data.ok);
        }
        window.addEventListener('message', on);
        window.postMessage({ fc: 'add', id: id, code: opt.code, qty: qty, method: opt.method }, '*');
        setTimeout(function () { if (!done) { window.removeEventListener('message', on); resolve(false); } }, 60000);
      });
    },
    refresh: function () { /* the site refreshes its own mini-cart after add */ }
  };
})();
