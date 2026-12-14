/* FridgeChef panel on Shufersal Online.
   1) searches the site for each item on the approved list (as the shopper, in their own browser)
   2) picks the right product: same product first, then cheapest incl. promos; unclear cases → FridgeChef AI agent
   3) the shopper reviews every choice, then the extension adds them with the site's own add-to-cart
   It never logs in for the shopper, never opens checkout, never pays (PRD iron rules 1–2). */
(function () {
  'use strict';
  var M = window.FCMatch;
  var SEARCH = '/online/he/search?text=';
  var state = { items: [], rows: [], phase: 'idle', loggedIn: null, note: '' };
  var host, ui;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '₪' + (Math.round(n * 100) / 100).toFixed(2); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function mount() {
    host = document.createElement('div');
    host.id = 'fridgechef-panel';
    host.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647';
    ui = host.attachShadow({ mode: 'open' });
    document.body.appendChild(host);
    ui.addEventListener('click', onClick);
    ui.addEventListener('change', onChange);
  }

  var CSS = '<style>:host{all:initial}*{box-sizing:border-box;font-family:Rubik,Arial,sans-serif}' +
    '.p{direction:rtl;width:380px;max-height:78vh;display:flex;flex-direction:column;background:#fff;color:#1A2420;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.25);overflow:hidden;font-size:13px}' +
    '.h{background:#0E3B2C;color:#fff;padding:12px 16px;display:flex;justify-content:space-between;align-items:center}.h b{font-size:15px}.h b span{color:#C8F169}' +
    '.x{background:none;border:0;color:#fff;font-size:18px;cursor:pointer}.b{padding:12px 16px;overflow:auto;display:flex;flex-direction:column;gap:8px}' +
    '.r{border:1px solid #DCE5E0;border-radius:12px;padding:8px 10px;display:flex;flex-direction:column;gap:4px}.r.skip{opacity:.5}' +
    '.t{display:flex;justify-content:space-between;gap:8px}.n{font-weight:700}.m{color:#55635C;font-size:12px}' +
    'select{width:100%;font:inherit;padding:4px;border-radius:8px;border:1px solid #DCE5E0}' +
    '.g{display:inline-block;border-radius:6px;padding:1px 6px;font-size:11px;font-weight:700}.ai{background:#C8F169;color:#0E3B2C}.pr{background:#FCE3B0;color:#5A3A00}.ok{background:#DFF3E6;color:#1F6B4F}.er{background:#F2B8A0;color:#5A1E06}' +
    '.f{padding:12px 16px;border-top:1px solid #DCE5E0;display:flex;flex-direction:column;gap:8px}' +
    '.btn{border:0;border-radius:12px;padding:11px;font:inherit;font-weight:700;cursor:pointer;background:#0E3B2C;color:#fff}.btn.pop{background:#C8F169;color:#0E3B2C}.btn:disabled{opacity:.5;cursor:default}' +
    '.w{background:#FFF4E5;border-radius:10px;padding:8px 10px}.s{font-size:11px;color:#55635C;text-align:center}</style>';

  function render() {
    var body = '', foot = '';
    if (state.phase === 'idle') {
      body = '<div>' + state.items.length + ' מוצרים מהרשימה שלך מחכים:</div><div class="m">' + state.items.map(function (i) { return esc(i.name) + (i.qty > 1 ? ' ×' + i.qty : ''); }).join(' · ') + '</div>';
      foot = '<button class="btn" data-a="find">מציאת המוצרים בשופרסל</button>';
    } else if (state.phase === 'finding') {
      body = '<div>מחפש… ' + state.rows.length + ' / ' + state.items.length + '</div>';
    } else {
      body = state.rows.map(function (r, i) {
        var chosen = r.options[r.choice];
        var tags = (r.ai ? '<span class="g ai">AI</span> ' : '') + (chosen && chosen.promo ? '<span class="g pr">' + chosen.promo.qty + ' ב־₪' + chosen.promo.price + '</span> ' : '') +
          (r.status === 'added' ? '<span class="g ok">✓ בעגלה</span>' : r.status === 'failed' ? '<span class="g er">לא נוסף</span>' : '');
        var sel = r.options.length ? '<select data-i="' + i + '">' + r.options.map(function (o, k) {
          return '<option value="' + k + '"' + (k === r.choice ? ' selected' : '') + '>' + esc(o.name) + ' — ' + money(o.cost) + '</option>';
        }).join('') + '<option value="-1"' + (r.choice < 0 ? ' selected' : '') + '>דילוג על המוצר</option></select>' : '<div class="m">לא נמצא מוצר מתאים — אפשר לחפש ידנית</div>';
        return '<div class="r' + (r.choice < 0 ? ' skip' : '') + '"><div class="t"><span class="n">' + esc(r.item.name) + (r.item.qty > 1 ? ' ×' + r.item.qty : '') + '</span><span>' + tags + '</span></div>' + (state.phase === 'done' ? '' : sel) + '</div>';
      }).join('');
      var chosen = state.rows.filter(function (r) { return r.choice >= 0; });
      var total = chosen.reduce(function (s, r) { return s + r.options[r.choice].cost; }, 0);
      if (state.phase === 'review') {
        // Guests can add to the cart too (Shufersal asks for a delivery area first) — so this is a hint, not a block.
        foot = '<div class="t"><span>סה״כ משוער</span><b>' + money(total) + '</b></div>' +
          '<button class="btn pop" data-a="add"' + (chosen.length ? '' : ' disabled') + '>הוספת ' + chosen.length + ' מוצרים לעגלה</button>' +
          (state.loggedIn === false ? '<div class="s">אם שופרסל תבקש לבחור אזור משלוח — בחרי בחלון שלהם וההוספה תמשיך.</div>' : '');
      } else if (state.phase === 'adding') {
        foot = '<div>מוסיף לעגלה… אם שופרסל מבקשת לבחור כתובת משלוח — בחרי בחלון שלהם.</div>';
      } else {
        foot = '<div class="w">' + esc(state.note) + '</div><button class="btn" data-a="close">סגירה</button>';
      }
    }
    ui.innerHTML = CSS + '<div class="p"><div class="h"><b>Fridge<span>Chef</span> · ממלא עגלה</b><button class="x" data-a="close" aria-label="סגירה">×</button></div>' +
      '<div class="b">' + body + '</div><div class="f">' + foot + '<div class="s">התוסף לא משלם ולא שומר סיסמאות. את בודקת ומשלמת בעצמך.</div></div></div>';
  }

  function searchItem(term) {
    return fetch(SEARCH + encodeURIComponent(term), { credentials: 'include' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (html) { return M.parseSearch(new DOMParser().parseFromString(html, 'text/html')); })
      .catch(function () { return []; });
  }

  function askAI(rows) {
    var need = rows.filter(function (r) { return r.candidates.length && (!r.options.length || r.options[0].score < 1); });
    if (!need.length) return Promise.resolve();
    var payload = need.map(function (r) { return { name: r.item.name, candidates: r.candidates.slice(0, 12).map(function (c) { return { code: c.code, name: c.name, price: c.price }; }) }; });
    return new Promise(function (resolve) {
      chrome.runtime.sendMessage({ type: 'aiMatch', items: payload }, function (res) {
        var picks = (res && res.picks) || [];
        picks.forEach(function (p) {
          var r = need.filter(function (x) { return x.item.name === p.name; })[0];
          if (!r || !p.code) return;
          var k = r.options.findIndex(function (o) { return o.code === p.code; });
          if (k < 0) {
            var c = r.candidates.filter(function (x) { return x.code === p.code; })[0];
            if (!c || c.out) return;
            r.options.unshift(Object.assign({}, c, { score: 1, cost: Math.round(M.lineCost(c, r.item.qty) * 100) / 100 }));
            k = 0;
          }
          r.choice = k; r.ai = true;
        });
        resolve();
      });
    });
  }

  function find() {
    state.phase = 'finding'; state.rows = []; render();
    var chain = Promise.resolve();
    state.items.forEach(function (item) {
      chain = chain.then(function () {
        return searchItem(item.search || item.name).then(function (cands) {
          var pick = M.pickBest(item.search || item.name, item.qty, cands);
          var best = pick.best ? pick.options.indexOf(pick.options.filter(function (o) { return o.code === pick.best.code; })[0]) : -1;
          state.rows.push({ item: item, candidates: cands, options: pick.options, choice: best, ai: false, status: null });
          render();
          return sleep(900 + Math.random() * 900); // human-like pace (spike: no CAPTCHA at this rate)
        });
      });
    });
    return chain.then(function () { return askAI(state.rows); }).then(function () {
      var all = [].concat.apply([], state.rows.map(function (r) { return r.candidates; }));
      state.loggedIn = all.length ? all.some(function (c) { return c.purchasable; }) : null;
      state.phase = 'review'; render();
    });
  }

  function addOne(opt, qty) {
    return new Promise(function (resolve) {
      var id = Math.random().toString(36).slice(2);
      var done = false;
      function on(e) {
        if (e.source !== window || !e.data || e.data.fc !== 'add-result' || e.data.id !== id) return;
        done = true; window.removeEventListener('message', on); resolve(e.data.ok);
      }
      window.addEventListener('message', on);
      window.postMessage({ fc: 'add', id: id, code: opt.code, qty: qty, method: opt.method }, '*');
      setTimeout(function () { if (!done) { window.removeEventListener('message', on); resolve(false); } }, 60000); // delivery-area modal may need the shopper
    });
  }

  function add() {
    state.phase = 'adding'; render();
    var chain = Promise.resolve(), okCount = 0;
    state.rows.forEach(function (r) {
      if (r.choice < 0) return;
      chain = chain.then(function () {
        return addOne(r.options[r.choice], r.item.qty).then(function (ok) {
          r.status = ok ? 'added' : 'failed'; if (ok) okCount++; render();
          return sleep(700);
        });
      });
    });
    return chain.then(function () {
      state.phase = 'done';
      var failed = state.rows.filter(function (r) { return r.status === 'failed'; }).length;
      state.note = 'נוספו ' + okCount + ' מוצרים לעגלה.' + (failed ? ' ' + failed + ' לא נוספו — אולי צריך לבחור אזור משלוח או להתחבר לשופרסל, ואז לנסות שוב.' : '') + ' פתחי את העגלה של שופרסל, בדקי ושלמי בעצמך.';
      chrome.storage.local.set(failed ? { results: { at: Date.now(), added: okCount } } : { pending: null, results: { at: Date.now(), added: okCount } }); // keep the list to retry failures
      render();
      if (window.cartRefresh) try { window.cartRefresh(); } catch (e) {}
    });
  }

  function onClick(e) {
    var a = e.target.closest('[data-a]'); if (!a) return;
    var act = a.getAttribute('data-a');
    if (act === 'close') host.remove();
    else if (act === 'find') find();
    else if (act === 'add') add();
    else if (act === 'recheck') location.reload();
  }
  function onChange(e) {
    if (e.target.tagName !== 'SELECT') return;
    var r = state.rows[Number(e.target.getAttribute('data-i'))];
    r.choice = Number(e.target.value); r.ai = false; render();
  }

  chrome.storage.local.get('pending', function (d) {
    var p = d && d.pending;
    if (!p || !p.items || !p.items.length || Date.now() - p.at > 24 * 3600 * 1000) return;
    state.items = p.items;
    mount(); render();
  });
})();
