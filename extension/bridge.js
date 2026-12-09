/* Runs on the FridgeChef site. Tells the app the extension is installed and receives the
   approved shopping list (only names + quantities — no account data). */
(function () {
  'use strict';
  document.documentElement.setAttribute('data-fridgechef-ext', '0.1.0');
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || e.data.fc !== 'cart') return;
    var items = Array.isArray(e.data.items) ? e.data.items : [];
    var clean = items.slice(0, 100).map(function (i) {
      return { name: String(i.name || '').slice(0, 80), search: String(i.search || i.name || '').slice(0, 80), qty: Math.max(1, Math.min(99, Math.round(Number(i.qty) || 1))) };
    }).filter(function (i) { return i.name; });
    chrome.storage.local.set({ pending: { items: clean, store: String(e.data.store || ''), at: Date.now() }, results: null }, function () {
      window.postMessage({ fc: 'cart-ok', count: clean.length }, '*');
    });
  });
})();
