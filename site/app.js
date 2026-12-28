/* FridgeChef app. Household data (list, baseline, store, orders) lives in Netlify Database,
   and scan, recipes, and cart deal-scoring run via Netlify Functions (with offline demo fallback). */
import * as L from './logic.js';
(function () {
  'use strict';

  // ---------- Configuration & offline fallbacks ----------
  var HABIT_RATIO = L.HABIT_RATIO;

  var RECIPES = [
    { id: 'pasta', title: 'פסטה שמנת פטריות', minutes: 20, ing: ['חמאה', 'פרמזן', 'שמנת לבישול', 'פטריות', 'פסטה פנה'] },
    { id: 'shakshuka', title: 'שקשוקה', minutes: 25, ing: ['ביצים L', 'עגבניות שרי', 'בצל', 'פלפל אדום'] },
    { id: 'salad', title: 'סלט ירקות', minutes: 10, ing: ['מלפפונים', 'עגבניות שרי', 'לימון'] }
  ];

  // Demo catalog. First candidate = preferred product. promo = { qty, price } means "qty for price".
  var CATALOG = {
    'חלב 3%': [{ t: 'חלב 3% תנובה 1 ל׳', p: 6.9 }, { t: 'חלב 3% טרה 1 ל׳', p: 6.5 }],
    'ביצים L': [{ t: 'ביצים L מארז 12', p: 13.9 }],
    'גבינה צהובה': [{ t: 'גבינה צהובה עמק 200 גר׳', p: 15.9, out: true }, { t: 'גבינה צהובה גלבוע 200 גר׳', p: 14.5 }],
    'יוגורט': [{ t: 'יוגורט 150 גר׳', p: 4.2, promo: { qty: 4, price: 12 } }],
    'עגבניות שרי': [{ t: 'עגבניות שרי 500 גר׳', p: 9.9 }],
    'מלפפונים': [{ t: 'מלפפון (יח׳)', p: 1.2 }],
    'גזר': [{ t: 'גזר 1 ק״ג', p: 5.9 }],
    'תפוזים': [{ t: 'תפוז (יח׳)', p: 1.5 }],
    'לימון': [{ t: 'לימון (יח׳)', p: 1.4 }],
    'מים מוגזים': [{ t: 'מים מוגזים 1.5 ל׳', p: 4.5, promo: { qty: 2, price: 7 } }],
    'שמנת לבישול': [{ t: 'שמנת לבישול 15% 250 מ״ל', p: 11, promo: { qty: 2, price: 18 } }],
    'פטריות': [{ t: 'פטריות שמפיניון 250 גר׳', p: 8.9 }],
    'פסטה פנה': [{ t: 'פסטה פנה 500 גר׳', p: 7.9 }, { t: 'פסטה פנה (מותג אחר) 500 גר׳', p: 6.9 }],
    'נייר סופג': [{ t: 'נייר סופג 6 גלילים', p: 19.9 }],
    'קפה שחור': [{ t: 'קפה שחור 100 גר׳', p: 12.9, promo: { qty: 2, price: 22 } }],
    'בצל': [{ t: 'בצל 1 ק״ג', p: 4.9 }],
    'פלפל אדום': [{ t: 'פלפל אדום 1 ק״ג', p: 9.9 }],
    "קוטג' 5%": [{ t: "קוטג' 5% 250 גר׳", p: 5.9 }],
    'פרמזן': [{ t: 'פרמזן 100 גר׳', p: 16.9 }],
    'חמאה': [{ t: 'חמאה 200 גר׳', p: 8.9 }]
  };
  var STORES = ['שופרסל אונליין', 'רמי לוי', 'ויקטורי', 'טיב טעם'];
  // chains the Chrome extension can fill a cart on
  var EXT_SITES = { 'שופרסל אונליין': 'https://www.shufersal.co.il/online/he/', 'טיב טעם': 'https://www.tivtaam.co.il/', 'ויקטורי': 'https://www.victoryonline.co.il/' };

  // ---------- State ----------
  var KEY = 'fridgechef-demo-v1';
  var initial = function () {
    return {
      onboarded: false, onboard: 'photo', store: STORES[0], baseline: [],
      tab: 'home', view: null, scan: 'camera', darkPhoto: false, scanned: false,
      list: [], recipeTab: 'fridge', lastSavings: null, cartBuilt: false, photoUrl: null, blockSite: false,
      authMode: 'login', authError: null, authBusy: false, authDismissed: false
    };
  };
  var S = load() || initial();
  S.view = null; S.photoUrl = null; S.darkPhoto = false; S.blockSite = false; S.authError = null; S.authBusy = false;
  if (!S.authMode) S.authMode = 'login';
  var agentTimer = null;
  var agent = null;
  var uploadedImage = null; // transient in-memory photo only — never saved to localStorage or DB
  var camStream = null;
  var camState = 'idle'; // 'idle' | 'starting' | 'live' | 'denied' | 'unsupported'
  var detectedBaseline = [];
  var scannedFridge = {};
  var detectSource = 'vision';

  function load() { try { var raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; } }
  function save() { try { var c = Object.assign({}, S, { view: null, photoUrl: null }); localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} }

  // ---------- Core logic lives in logic.js (covered by tests) ----------
  var norm = L.norm;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '₪' + (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''); }
  var missingItems = L.missingItems;
  function currentFridge() {
    if (S.scanned) return scannedFridge;
    var m = {}; S.baseline.forEach(function (b) { m[b.name] = b.qty; }); return m;
  }
  function habitSuggestions() { return L.habitSuggestions(serverHistory || [], S.list, HABIT_RATIO); }
  function invalidateCart() { if (S.cartBuilt || agent) { S.cartBuilt = false; agent = null; clearInterval(agentTimer); } }
  function addItem(name, qty, source) { L.addItem(S.list, name, qty, source); invalidateCart(); }
  function recipeStatus(r) { return L.recipeStatus(r, currentFridge()); }
  function bestDeal(item) { return L.bestDeal(item, CATALOG); }

  // ---------- Icons ----------
  var IC = {
    cam: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z M12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    home: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-7 9 7 M5 10v10h14V10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
    book: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5z M9 8h6 M9 12h6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
    list: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11 M9 12h11 M9 18h11 M4.5 6h.5 M4.5 12h.5 M4.5 18h.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
    cart: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.4 11h10.2L20 7H6.3 M9 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M17 20.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chev: '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    user: '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
  };

  // ---------- Views ----------
  function viewOnboard() {
    var sheet;
    var camFailed = camState === 'denied' || camState === 'unsupported';
    var topAction = S.onboard === 'done'
      ? '<button class="chip" data-a="backToOnboardPhoto" style="background:rgba(0,0,0,.5)">' + IC.back + ' חזרה לצילום</button>'
      : (S.baseline.length
        ? '<button class="chip" data-a="cancelOnboard" aria-label="סגירה" style="background:rgba(0,0,0,.5)">✕ סגירה</button>'
        : '<button class="chip" data-a="openAuth" aria-label="חזרה" style="background:rgba(0,0,0,.5)">' + IC.back + ' חזרה</button>');
    if (S.onboard === 'photo') {
      if (S.photoUrl) {
        sheet = '<h2>התמונה מוכנה לזיהוי</h2><p class="muted">התמונה מעובדת בזיכרון בלבד ולא נשמרת בשרת.</p>' +
          '<button class="btn" data-a="detect"' + (uploadedImage ? '' : ' disabled') + '>זיהוי המוצרים מהתמונה</button>' +
          '<button class="btn ghost" data-a="retakePhoto">צילום מחדש</button>';
      } else {
        sheet = '<h2>צלמי את המקרר המלא</h2><p class="muted">' +
          (camFailed ? 'אין גישה למצלמה כרגע — אפשר לאשר הרשאה או להעלות תמונה מהמכשיר.' : 'כווני את המצלמה למקרר המלא ולחצי לצילום.') + '</p>' +
          (camFailed
            ? '<button class="btn pop" data-a="retryCamera">פתיחת מצלמה מחדש</button>'
            : '<button class="btn pop" data-a="capturePhoto"' + (camState === 'live' ? '' : ' disabled') + '>' + (camState === 'live' ? 'צילום תמונה' : 'פותח מצלמה…') + '</button>') +
          '<label class="btn ghost" style="display:flex;align-items:center;justify-content:center;cursor:pointer">או העלאת תמונה מהמכשיר<input type="file" accept="image/*" capture="environment" data-upload hidden></label>' +
          '<button class="link" data-a="manualBaseline" style="align-self:center">או הזנת מלאי בסיס ידנית</button>';
      }
    } else if (S.onboard === 'detecting') {
      sheet = '<h2>מזהה מוצרים…</h2><p class="muted">התמונה מעובדת בזיכרון בלבד ולא נשמרת בשרת.</p>';
    } else {
      var chips = detectedBaseline.length
        ? '<div class="chips">' + detectedBaseline.map(function (f, idx) {
            return '<span>' + esc(f.name) + (f.qty > 1 ? ' ×' + f.qty : '') +
              ' <button type="button" data-a="removeBaseItem" data-v="' + idx + '" aria-label="הסרה" style="border:0;background:none;color:var(--muted);cursor:pointer;padding:0 2px;font-weight:700">×</button></span>';
          }).join('') + '</div>'
        : '<p class="muted" style="margin:0">עדיין אין מוצרים במלאי הבסיס — הוסיפי פריט למטה או צלמי שוב.</p>';
      sheet = '<h2>' + detectedBaseline.length + ' מוצרים במלאי הבסיס</h2>' +
        '<p class="muted" style="margin:0">' + (detectSource === 'vision' ? 'זוהו מהתמונה שלך — ניתן להסיר או להוסיף לפני השמירה.' : 'ניתן להוסיף או להסיר פריטים לפני השמירה.') + '</p>' +
        chips +
        '<form class="addrow" data-form="addBase"><input placeholder="הוספת מוצר למלאי הבסיס…" autocomplete="off" style="border:1px solid var(--line)"><button type="submit" aria-label="הוספה">+</button></form>' +
        '<div><div class="muted" style="margin-bottom:6px">רשת מועדפת</div><div class="chips">' +
        STORES.map(function (s) { return '<button class="mini' + (s === S.store ? ' pop' : '') + '" style="margin:0" data-a="store" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div></div>' +
        '<button class="btn" data-a="saveBaseline"' + (detectedBaseline.length ? '' : ' disabled') + '>שמירת מלאי הבסיס</button>';
    }
    var photoBox;
    if (S.photoUrl) {
      photoBox = '<div class="photo"><img src="' + esc(S.photoUrl) + '" alt="מקרר פתוח ומלא">' +
        '<div class="top"><span class="pill">מקרר מלא · מלאי בסיס</span>' + topAction + '</div>' +
        (S.onboard === 'detecting' ? '<div class="scanning">מזהה…</div>' : '') + '</div>';
    } else if (S.onboard === 'photo' && !camFailed) {
      photoBox = '<div class="photo" style="height:360px"><video data-cam autoplay playsinline muted></video>' +
        '<div class="top"><span class="pill">מקרר מלא · מלאי בסיס</span>' + topAction + '</div>' +
        '<span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span>' +
        (camState === 'live' ? '<button class="shutter" data-a="capturePhoto" aria-label="צילום תמונה"></button>' : '<div class="scanning">פותח מצלמה…</div>') +
        '</div>';
    } else {
      photoBox = '<div class="photo empty-photo" style="height:220px">' +
        '<div class="top"><span class="pill">מקרר מלא · מלאי בסיס</span>' + topAction + '</div>' +
        IC.cam + '<div><b style="color:#fff;display:block;font-size:16px">העלי תמונה של המקרר המלא</b><span style="font-size:13px">לזיהוי מוצרי הבסיס של הבית</span></div>' +
        (S.onboard === 'detecting' ? '<div class="scanning">מזהה…</div>' : '') + '</div>';
    }
    return '<div class="screen">' + photoBox + '<div class="sheet">' + sheet + '</div></div>';
  }

  function viewAuth() {
    var isReg = S.authMode === 'register';
    var seg = '<div class="seg">' +
      '<button type="button" class="' + (!isReg ? 'on' : '') + '" data-a="authMode" data-v="login">התחברות</button>' +
      '<button type="button" class="' + (isReg ? 'on' : '') + '" data-a="authMode" data-v="register">הרשמה</button></div>';
    var err = S.authError ? '<div class="warnbox" role="alert">' + esc(S.authError) + '</div>' : '';
    var nameField = isReg
      ? '<div class="field"><label for="authName">שם מלא</label><input id="authName" name="name" type="text" autocomplete="name" placeholder="השם שלך" required minlength="2" maxlength="60"></div>'
      : '';
    return '<div class="screen">' +
      '<header class="head"><div class="row"><span class="brand">Fridge<span>Chef</span></span>' +
      '<button class="chip" type="button" data-a="closeAuth" aria-label="סגירה">✕ סגירה</button>' +
      '</div><h2>' + (isReg ? 'יצירת חשבון חדש' : 'ברוכה הבאה') + '</h2>' +
      '<p style="margin:0;font-size:13px;color:#CBE0D5">סנכרון רשימת הקניות, מלאי הבסיס וההרגלים בין כל המכשירים.</p>' +
      seg + '</header>' +
      '<div class="scroll">' +
      '<form class="card" data-form="auth" style="display:flex;flex-direction:column;gap:14px;padding:18px">' +
      err + nameField +
      '<div class="field"><label for="authEmail">אימייל</label><input id="authEmail" name="email" type="email" dir="ltr" autocomplete="email" placeholder="name@example.com" required></div>' +
      '<div class="field"><label for="authPass">סיסמה</label><input id="authPass" name="password" type="password" dir="ltr" autocomplete="' + (isReg ? 'new-password' : 'current-password') + '" placeholder="לפחות 6 תווים" required minlength="6"></div>' +
      '<button class="btn" type="submit"' + (S.authBusy ? ' disabled' : '') + '>' +
      (S.authBusy ? 'מתחבר…' : (isReg ? 'הרשמה והמשך' : 'התחברות')) + '</button>' +
      '</form>' +
      '<button class="link" type="button" data-a="guestContinue" style="align-self:center">המשך ללא חשבון (שמירה במכשיר זה בלבד)</button>' +
      '</div></div>';
  }

  function header(title, extra) {
    var profileLabel = authUser ? esc(authUser.name.split(' ')[0]) : 'פרופיל';
    var authChip = '<button class="chip pop" data-a="openAccount" title="פרופיל והגדרות">' + IC.user + profileLabel + '</button>';
    var backBtn = S.tab !== 'home'
      ? '<button class="back-btn" data-a="tab" data-v="home" aria-label="חזרה למסך הבית">' + IC.back + '</button>'
      : '';
    return '<header class="head"><div class="row"><span class="brand">Fridge<span>Chef</span></span><div class="head-actions">' +
      authChip + '<button class="chip" data-a="cycleStore" title="החלפת רשת">' + esc(S.store) + '</button></div></div>' +
      (title ? '<div style="display:flex;align-items:center;gap:10px">' + backBtn + '<h2>' + title + '</h2></div>' : '') + (extra || '') + '</header>';
  }
  function nav() {
    var tabs = [['home', 'בית', IC.home], ['recipes', 'מתכונים', IC.book], ['list', 'רשימה', IC.list], ['cart', 'סל', IC.cart]];
    return '<nav class="nav">' + tabs.map(function (t) {
      return '<button class="' + (S.tab === t[0] ? 'on' : '') + '" data-a="tab" data-v="' + t[0] + '"><span class="ic">' + t[2] + '</span>' + t[1] + '</button>';
    }).join('') + '</nav>';
  }

  function viewHome() {
    var habits = habitSuggestions().length;
    var missingCount = S.scanned ? missingItems(S.baseline, scannedFridge).length : null;
    var greeting = authUser ? 'שלום ' + esc(authUser.name.split(' ')[0]) : 'הקנייה הבאה שלך';
    return '<div class="screen">' + header(greeting) + '<div class="scroll">' +
      '<button class="hero" data-a="openScan"><span><b>סריקת מקרר</b><span style="font-size:13.5px;opacity:.85">' +
      (S.scanned ? 'נמצאו ' + missingCount + ' חסרים מול מלאי הבסיס · סריקה מחדש' : 'צלמי את המקרר הריק כדי לזהות מה חסר') +
      '</span></span><span class="ico" style="color:var(--pop)">' + IC.cam + '</span></button>' +
      '<div class="kpis">' +
      '<div class="card kpi"><b>' + S.baseline.length + '</b><span class="muted">במלאי הבסיס</span></div>' +
      '<div class="card kpi"><b>' + habits + '</b><span class="muted">הצעות מהרגלים</span></div></div>' +
      '<button class="rowlink" data-a="tab" data-v="list"><span><span class="muted" style="display:block;font-weight:400">רשימה פעילה</span>' +
      (S.list.length ? S.list.length + ' פריטים ברשימה' : 'הרשימה ריקה כרגע') + '</span>' + IC.chev + '</button>' +
      '<button class="rowlink" data-a="tab" data-v="recipes"><span><span class="muted" style="display:block;font-weight:400">מתכונים</span>ממה שיש במקרר</span>' + IC.chev + '</button>' +
      '<div class="card dark" style="display:flex;justify-content:space-between;align-items:center"><span>חיסכון בקנייה האחרונה</span><b style="color:var(--pop);font-size:20px">' + (S.lastSavings != null ? money(S.lastSavings) : '—') + '</b></div>' +
      '</div>' + nav() + '</div>';
  }

  function viewScan() {
    var body = '';
    if (S.scan === 'result') {
      var miss = missingItems(S.baseline, scannedFridge);
      var foundKeys = Object.keys(scannedFridge).filter(function (k) { return scannedFridge[k] > 0; });
      var foundHtml = foundKeys.length
        ? '<div><div class="muted" style="margin-bottom:6px">זוהו במקרר כרגע (לא ייכנסו לרשימה):</div><div class="chips">' +
          foundKeys.map(function (k) { return '<span>✓ ' + esc(k) + (scannedFridge[k] > 1 ? ' ×' + scannedFridge[k] : '') + '</span>'; }).join('') + '</div></div>'
        : '<div class="muted">לא זוהו מוצרים קיימים במקרר.</div>';
      var missHtml = miss.length
        ? '<div>' + miss.map(function (m) {
            var baseItem = S.baseline.filter(function (b) { return b.name === m.name; })[0];
            var baseQty = baseItem ? baseItem.qty : m.qty;
            var curQty = Math.max(0, baseQty - m.qty);
            var status = curQty === 0
              ? '<span class="badge sub" style="margin-right:auto">נגמר' + (m.qty > 1 ? ' (חסר ' + m.qty + ')' : '') + '</span>'
              : '<span class="muted" style="margin-right:auto">נשאר ' + curQty + ' מתוך ' + baseQty + ' · חסר ' + m.qty + '</span>';
            return '<div class="line"><span class="name">' + esc(m.name) + '</span>' + status + '</div>';
          }).join('') + '</div>'
        : '<div class="empty" style="padding:12px 0">המקרר מלא — אין פריטים חסרים מול מלאי הבסיס!</div>';
      body = '<div class="sheet">' + foundHtml +
        '<div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:4px"><h2>' + miss.length + ' חסרים</h2><span class="muted">מול מלאי הבסיס</span></div>' +
        missHtml +
        '<button class="btn" data-a="createList"' + (miss.length ? '' : ' disabled') + '>הוספת החסרים לרשימת הקניות</button>' +
        '<button class="btn ghost" data-a="retake">צילום חוזר</button></div>';
    } else if (S.scan === 'lowq') {
      body = '<div class="sheet"><h2>התמונה חשוכה מדי</h2><div class="warnbox">ציון הביטחון נמוך מ־0.65 — לא מחשבים חוסרים על תמונה כזו. נסי שוב עם יותר אור או קרוב יותר למדף.</div>' +
        '<button class="btn" data-a="retake">צילום חוזר</button></div>';
    } else {
      var camFailed = camState === 'denied' || camState === 'unsupported';
      if (S.photoUrl) {
        body = '<div class="sheet"><h2>התמונה מוכנה לסריקה</h2><p class="muted" style="margin:0">נשווה את מה שרואים במקרר מול מלאי הבסיס ונציג רק את מה שחסר.</p>' +
          '<button class="btn" data-a="doScan"' + (uploadedImage ? '' : ' disabled') + '>' + (S.scan === 'scanning' ? 'סורק…' : 'זיהוי מה חסר') + '</button>' +
          '<button class="btn ghost" data-a="retakePhoto">צילום מחדש</button></div>';
      } else {
        body = '<div class="sheet"><h2>סריקת מקרר ריק</h2><p class="muted" style="margin:0">' +
          (camFailed ? 'אין גישה למצלמה כרגע — אפשר לאשר הרשאה או להעלות תמונה מהמכשיר.' : 'כווני את המצלמה למקרר הריק ולחצי לצילום.') + '</p>' +
          (camFailed
            ? '<button class="btn pop" data-a="retryCamera">פתיחת מצלמה מחדש</button>'
            : '<button class="btn pop" data-a="capturePhoto"' + (camState === 'live' ? '' : ' disabled') + '>' + (camState === 'live' ? 'צילום תמונה' : 'פותח מצלמה…') + '</button>') +
          '<label class="btn ghost" style="display:flex;align-items:center;justify-content:center;cursor:pointer">או העלאת תמונה מהמכשיר<input type="file" accept="image/*" capture="environment" data-upload hidden></label></div>';
      }
    }
    var scanCamFailed = camState === 'denied' || camState === 'unsupported';
    var closeBtn = '<button class="chip" data-a="closeView" aria-label="סגירה" style="background:rgba(0,0,0,.5)">✕ סגירה</button>';
    var photoBox;
    if (S.photoUrl) {
      photoBox = '<div class="photo" style="height:300px"><img src="' + esc(S.photoUrl) + '" alt="תצוגת מצלמה" style="opacity:' + (S.darkPhoto ? '.35' : '.9') + '">' +
        '<div class="top"><span class="pill">סריקת מקרר ריק</span>' + closeBtn + '</div>' +
        '<span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span>' +
        (S.scan === 'scanning' ? '<div class="scanning">סורק…</div>' : '') + '</div>';
    } else if (S.scan === 'camera' && !scanCamFailed) {
      photoBox = '<div class="photo" style="height:380px"><video data-cam autoplay playsinline muted></video>' +
        '<div class="top"><span class="pill">סריקת מקרר ריק</span>' + closeBtn + '</div>' +
        '<span class="corner c1"></span><span class="corner c2"></span><span class="corner c3"></span><span class="corner c4"></span>' +
        (camState === 'live' ? '<button class="shutter" data-a="capturePhoto" aria-label="צילום תמונה"></button>' : '<div class="scanning">פותח מצלמה…</div>') +
        '</div>';
    } else {
      photoBox = '<div class="photo empty-photo" style="height:220px">' +
        '<div class="top"><span class="pill">סריקת מקרר ריק</span>' + closeBtn + '</div>' +
        IC.cam + '<div><b style="color:#fff;display:block;font-size:16px">העלי תמונה של המקרר הריק</b><span style="font-size:13px">נשווה מול מלאי הבסיס ונמצא מה חסר</span></div>' +
        (S.scan === 'scanning' ? '<div class="scanning">סורק…</div>' : '') + '</div>';
    }
    return '<div class="screen" style="background:var(--dark)">' + photoBox + body + '</div>';
  }

  function viewRecipes() {
    var list = RECIPES.map(function (r) { var st = recipeStatus(r); return { r: r, st: st, have: st.filter(function (x) { return x.have; }).length }; });
    if (S.recipeTab === 'fridge') list = list.filter(function (x) { return x.have > 0; }).sort(function (a, b) { return b.have / b.st.length - a.have / a.st.length; });
    var seg = '<div class="seg"><button class="' + (S.recipeTab === 'fridge' ? 'on' : '') + '" data-a="rtab" data-v="fridge">ממה שיש במקרר</button><button class="' + (S.recipeTab === 'catalog' ? 'on' : '') + '" data-a="rtab" data-v="catalog">קטלוג</button></div>';
    var cards = list.map(function (x) {
      var missing = x.st.filter(function (i) { return !i.have; });
      return '<div class="card" style="display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:18px">' + esc(x.r.title) + '</b><span class="muted">' + x.r.minutes + ' דק׳</span></div>' +
        x.st.map(function (i) { return '<div class="ing"><span class="dot ' + (i.have ? 'have">✓' : 'miss">+') + '</span>' + esc(i.name) + '<small>' + (i.have ? 'יש' : 'חסר') + '</small></div>'; }).join('') +
        (missing.length ? '<button class="btn" data-a="addRecipe" data-v="' + x.r.id + '">הוספת ' + missing.length + ' החסרים לרשימה</button>' : '<div class="muted">יש הכול בבית</div>') + '</div>';
    }).join('') || '<div class="empty">אין מתכונים שמתאימים למה שיש במקרר</div>';
    return '<div class="screen">' + header('מתכונים', seg) + '<div class="scroll">' + cards + '</div>' + nav() + '</div>';
  }

  function viewList() {
    var habits = habitSuggestions();
    var add = '<form class="addrow" data-form="add"><label for="addItem" style="position:absolute;width:1px;height:1px;overflow:hidden">הוספת פריט</label><input id="addItem" placeholder="הוספת פריט…" autocomplete="off"><button type="submit" aria-label="הוספה">+</button></form>';
    var title = 'רשימת קניות <span style="font-size:14px;color:var(--pop);font-weight:600">' + S.list.length + ' פריטים</span>';
    var lines = S.list.length ? '<div class="card" style="padding:4px 16px">' + S.list.map(function (i, idx) {
      return '<div class="line"><span class="name">' + esc(i.name) + (i.qty > 1 ? ' <span class="muted">×' + i.qty + '</span>' : '') + '</span>' +
        i.sources.map(function (s) { return '<span class="src">' + esc(s) + '</span>'; }).join('') +
        '<button class="mini" data-a="have" data-v="' + idx + '">יש לי בבית</button></div>';
    }).join('') + '</div>' : '<div class="empty">הרשימה ריקה — סרקי את המקרר או הוסיפי פריט</div>';
    var hab = habits.length ? '<div class="card dark" style="display:flex;flex-direction:column;gap:10px"><b style="color:var(--pop);font-size:13px">מההרגלים שלך</b>' +
      habits.map(function (h) { return '<div style="display:flex;justify-content:space-between;align-items:center"><span>' + esc(h.name) + ' <span style="color:#B9CCC2;font-size:12px">כל ~' + h.avgDays + ' יום</span></span><button class="mini pop" style="margin:0" data-a="addHabit" data-v="' + esc(h.name) + '">+ הוספה</button></div>'; }).join('') + '</div>' : '';
    return '<div class="screen">' + header(title, add) + '<div class="scroll">' + lines + hab +
      '<button class="btn" data-a="buildCart"' + (S.list.length ? '' : ' disabled') + '>בניית סל משתלם</button></div>' + nav() + '</div>';
  }

  function viewCart() {
    if (!agent) {
      return '<div class="screen">' + header('סוכן הסל') + '<div class="scroll"><div class="card"><b>עוד לא נבנה סל</b><p class="muted">הסוכן ממלא עגלה באתר הרשת לפי הרשימה, בוחר מבצעים ומסמן תחליפים — ועוצר לפני תשלום.</p></div>' +
        '<button class="btn" data-a="buildCart"' + (S.list.length ? '' : ' disabled') + '>בניית סל משתלם</button></div>' + nav() + '</div>';
    }
    if (agent.blocked) {
      var byCat = L.groupByCategory(S.list, S.baseline);
      return '<div class="screen">' + header('סוכן הסל') + '<div class="scroll"><div class="warnbox">אתר הרשת חסם את הגישה האוטומטית. במקום להיתקע — הנה הרשימה מסודרת לפי מחלקות, להעתקה מהירה.</div>' +
        Object.keys(byCat).map(function (c) { return '<div class="card"><b>' + esc(c) + '</b>' + byCat[c].map(function (i) { return '<div class="line"><span class="name">' + esc(i.name) + '</span><span class="muted" style="margin-right:auto">×' + i.qty + '</span></div>'; }).join('') + '</div>'; }).join('') +
        '<button class="btn pop" data-a="copyList">העתקת הרשימה</button><button class="btn ghost" data-a="resetAgent">חזרה</button></div>' + nav() + '</div>';
    }
    var done = agent.done, total = S.list.length;
    var head = '<div style="display:flex;justify-content:space-between;font-size:13px"><span>' + (done ? 'הסל מוכן' : 'ממלא סל ב' + esc(S.store) + '…') + '</span><span style="color:var(--pop);font-weight:700;direction:ltr">' + agent.rows.length + ' / ' + total + '</span></div>' +
      '<div class="progress"><div style="width:' + (total ? agent.rows.length / total * 100 : 0) + '%"></div></div>';
    var rows = agent.rows.map(function (d, idx) {
      if (d.none) return '<div class="line"><span class="name">' + esc(d.item.name) + '</span><span class="badge sub" style="margin-right:auto">אזל — לא נוסף</span></div>';
      var badge = d.sub && !d.approved ? '<span class="badge sub">תחליף לאישורך</span>' : d.promo ? '<span class="badge promo">מבצע ' + esc(d.promo) + '</span>' : '<span class="badge ok">✓ בעגלה</span>';
      var subBtns = d.sub && !d.approved ? '<div style="display:flex;gap:8px;width:100%"><button class="mini" style="margin:0;flex:1;background:var(--dark);color:#fff;border:0" data-a="approveSub" data-v="' + idx + '">אישור</button><button class="mini" style="margin:0;flex:1" data-a="removeSub" data-v="' + idx + '">הסרה</button></div>' : '';
      return '<div class="line" style="flex-wrap:wrap"><span style="display:flex;flex-direction:column"><span class="name">' + esc(d.item.name) + (d.item.qty > 1 ? ' ×' + d.item.qty : '') + '</span><span class="muted" style="font-size:12px">' + esc(d.product) + ' · ' + money(d.cost) + '</span></span><span style="margin-right:auto">' + badge + '</span>' + subBtns + '</div>';
    }).join('');
    var sum = agent.rows.reduce(function (a, d) { return a + (d.cost || 0); }, 0);
    var save = agent.rows.reduce(function (a, d) { return a + (d.savings || 0); }, 0);
    var pending = agent.rows.some(function (d) { return d.sub && !d.approved; });
    return '<div class="screen">' + header('סוכן הסל', head) + '<div class="scroll"><div class="card" style="padding:4px 16px">' + rows + '</div>' +
      (done ? '<div class="card dark" style="display:flex;justify-content:space-between;align-items:center"><span>חיסכון ממבצעים</span><b style="color:var(--pop);font-size:22px">' + money(save) + '</b></div>' +
        '<div class="card" style="display:flex;justify-content:space-between"><span class="muted">סה״כ משוער (מחירי דמו)</span><b>' + money(sum) + '</b></div>' +
        '<button class="btn pop" data-a="checkout"' + (pending ? ' disabled' : '') + '>' + (pending ? 'יש תחליף שמחכה לאישורך' : 'מעבר לתשלום באתר הרשת') + '</button>' +
        (EXT_SITES[S.store] ? '<button class="btn" data-a="toExtension"' + (pending ? ' disabled' : '') + '>מילוי העגלה ב' + esc(S.store) + ' (תוסף כרום)</button>' : '') +
        '<p class="muted" style="text-align:center;margin:0">התשלום מתבצע אצלך, באתר הרשת. הסוכן לא משלם.</p>' : '') +
      '</div>' + nav() + '</div>';
  }

  // ---------- Render ----------
  var root = document.getElementById('app');
  var toastTimer = null;
  function wantsCamera() {
    if (S.photoUrl || S.view === 'auth' || (!authUser && !S.authDismissed)) return false;
    if (!S.onboarded) return S.onboard === 'photo';
    return S.view === 'scan' && S.scan === 'camera';
  }
  function stopCamera() {
    if (camStream) {
      camStream.getTracks().forEach(function (t) { t.stop(); });
      camStream = null;
    }
    if (camState === 'live' || camState === 'starting') camState = 'idle';
  }
  function attachCamera() {
    var v = root.querySelector('video[data-cam]');
    if (v && camStream) {
      if (v.srcObject !== camStream) v.srcObject = camStream;
      v.play().catch(function () {});
    }
  }
  function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camState = 'unsupported'; render(); return;
    }
    camState = 'starting';
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(function (stream) {
        if (!wantsCamera()) {
          stream.getTracks().forEach(function (t) { t.stop(); });
          camState = 'idle';
          return;
        }
        camStream = stream;
        camState = 'live';
        render();
      }).catch(function () {
        camStream = null;
        camState = 'denied';
        if (wantsCamera()) render();
      });
  }
  function syncCamera() {
    if (!wantsCamera()) { stopCamera(); return; }
    if (camStream) { attachCamera(); return; }
    if (camState === 'idle') startCamera();
  }
  function captureFromCamera() {
    var v = root.querySelector('video[data-cam]');
    if (!v || !v.videoWidth || !v.videoHeight) { toast('המצלמה עדיין נטענת — נסי שוב בעוד רגע'); return; }
    var k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    var c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    var data = c.toDataURL('image/jpeg', 0.8);
    if (S.photoUrl && S.photoUrl.indexOf('blob:') === 0) URL.revokeObjectURL(S.photoUrl);
    S.photoUrl = data;
    uploadedImage = { base64: data.slice(data.indexOf(',') + 1), mimeType: 'image/jpeg' };
    stopCamera();
    render();
    toast('התמונה צולמה');
  }

  function render() {
    var html;
    if (S.view === 'auth' || (!authUser && !S.authDismissed)) html = viewAuth();
    else if (!S.onboarded) html = viewOnboard();
    else if (S.view === 'scan') html = viewScan();
    else html = { home: viewHome, recipes: viewRecipes, list: viewList, cart: viewCart }[S.tab]();
    root.innerHTML = html;
    syncCamera();
    save();
    scheduleSync();
  }
  function toast(msg) {
    var old = root.querySelector('.toast'); if (old) old.remove();
    var t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; root.appendChild(t);
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.remove(); }, 2200);
  }
  function modal(title, body, actions) {
    var m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = '<div class="box" role="dialog" aria-modal="true"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h3>' + title + '</h3><button type="button" class="close-x" data-close aria-label="סגירה">✕</button></div><p class="muted" style="margin:0;font-size:14px;line-height:1.55">' + body + '</p>' + actions + '<button class="btn ghost" data-close>סגירה</button></div>';
    m.addEventListener('click', function (e) { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
    root.appendChild(m);
  }

  function startAgent() {
    clearInterval(agentTimer);
    S.tab = 'cart'; S.view = null;
    if (S.blockSite) { agent = { blocked: true }; render(); return; }
    agent = { rows: [], done: false };
    render();
    var reveal = function (scoredRows) {
      var queue = scoredRows.slice();
      agentTimer = setInterval(function () {
        if (!queue.length) { clearInterval(agentTimer); agent.done = true; S.cartBuilt = true; S.lastSavings = L.totalSavings(agent.rows); if (S.tab === 'cart') render(); return; }
        agent.rows.push(queue.shift());
        if (S.tab === 'cart') render();
      }, 220);
    };
    var payload = JSON.stringify({ store: S.store, items: S.list.map(function (i) { return { name: i.name, qty: i.qty }; }) });
    api('POST', payload, '/api/cart')
      .then(function (d) { reveal(d.rows); if (d.aiMatched) toast('ה־AI התאים ' + d.aiMatched + ' מוצרים לקטלוג הרשת'); })
      .catch(function () { reveal(S.list.map(bestDeal)); });
  }

  // Phone photos are several MB: shrink to ≤1280px JPEG in the browser before sending (PRD: compress on client).
  function compressImage(url, maxSide, quality) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.onload = function () {
        var k = Math.min(1, maxSide / Math.max(im.naturalWidth, im.naturalHeight));
        var c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        var data = c.toDataURL('image/jpeg', quality);
        resolve({ base64: data.slice(data.indexOf(',') + 1), mimeType: 'image/jpeg' });
      };
      im.onerror = reject;
      im.src = url;
    });
  }

  function runScan(mode) {
    var body = { mode: mode, baselineNames: S.baseline.map(function (b) { return b.name; }) };
    if (uploadedImage) { body.imageBase64 = uploadedImage.base64; body.mimeType = uploadedImage.mimeType; }
    return api('POST', JSON.stringify(body), '/api/scan');
  }

  // ---------- Events ----------
  root.addEventListener('click', function (e) {
    var el = e.target.closest('[data-a]'); if (!el || el.tagName === 'INPUT') return;
    var a = el.getAttribute('data-a'), v = el.getAttribute('data-v');
    switch (a) {
      case 'authMode': S.authMode = v; S.authError = null; render(); break;
      case 'openAuth': S.view = 'auth'; S.authError = null; render(); break;
      case 'closeAuth': S.view = null; S.authDismissed = true; render(); break;
      case 'guestContinue': S.view = null; S.authDismissed = true; S.authError = null; render(); break;
      case 'openAccount':
        openAccountModal();
        break;
      case 'createInvite': createHouseholdInvite(); break;
      case 'copyInvite':
        if (v) {
          try { navigator.clipboard.writeText(v).then(function () { toast('קוד ההזמנה הועתק'); }, function () { toast('לא הצלחתי להעתיק'); }); } catch (err) { toast('לא הצלחתי להעתיק'); }
        }
        break;
      case 'logout': doLogout(); break;
      case 'manualBaseline':
        detectedBaseline = S.baseline.length ? S.baseline.map(function (b) { return Object.assign({}, b); }) : [];
        detectSource = 'manual'; S.onboard = 'done'; render(); break;
      case 'removeBaseItem':
        detectedBaseline.splice(+v, 1); render(); break;
      case 'detect':
        if (!uploadedImage) { toast('העלי קודם תמונה של המקרר המלא'); break; }
        S.onboard = 'detecting'; render();
        runScan('baseline').then(function (d) {
          uploadedImage = null;
          if (d.lowQuality) {
            S.onboard = 'photo'; render(); toast('התמונה לא ברורה מספיק — נסי שוב עם יותר אור'); return;
          }
          detectedBaseline = (d.items || []).slice();
          detectSource = d.source; S.onboard = 'done'; render();
        }).catch(function () {
          uploadedImage = null; S.onboard = 'photo'; render();
          toast('הזיהוי האוטומטי לא זמין כרגע — נסי שוב או הזיני ידנית');
        }); break;
      case 'store': S.store = v; render(); break;
      case 'cycleStore': S.store = STORES[(STORES.indexOf(S.store) + 1) % STORES.length]; render(); toast('רשת: ' + S.store); saveBaseline(); break;
      case 'saveBaseline':
        if (!detectedBaseline.length) { toast('הוסיפי לפחות מוצר אחד למלאי הבסיס'); break; }
        S.baseline = detectedBaseline.map(function (f) { return Object.assign({}, f); });
        S.onboarded = true; S.tab = 'home'; S.photoUrl = null; uploadedImage = null; render(); toast('מלאי הבסיס נשמר');
        saveBaseline(); break;
      case 'capturePhoto': captureFromCamera(); break;
      case 'retakePhoto':
        if (S.photoUrl && S.photoUrl.indexOf('blob:') === 0) URL.revokeObjectURL(S.photoUrl);
        S.photoUrl = null; uploadedImage = null; camState = 'idle'; render(); break;
      case 'retryCamera': camState = 'idle'; render(); break;
      case 'backToOnboardPhoto':
        if (S.photoUrl && S.photoUrl.indexOf('blob:') === 0) URL.revokeObjectURL(S.photoUrl);
        S.onboard = 'photo'; S.photoUrl = null; uploadedImage = null; camState = 'idle'; render(); break;
      case 'cancelOnboard':
        stopCamera(); S.onboarded = true; S.photoUrl = null; uploadedImage = null; render(); break;
      case 'rebaseline': S.onboarded = false; S.onboard = 'photo'; S.scanned = false; S.view = null; S.photoUrl = null; uploadedImage = null; camState = 'idle'; render(); break;
      case 'tab': S.tab = v; S.view = null; render(); break;
      case 'openScan': S.view = 'scan'; S.scan = 'camera'; S.photoUrl = null; uploadedImage = null; camState = 'idle'; render(); break;
      case 'closeView': S.view = null; S.photoUrl = null; uploadedImage = null; stopCamera(); render(); break;
      case 'doScan':
        if (S.scan === 'scanning') return;
        if (!uploadedImage) { toast('צלמי או העלי קודם תמונה של המקרר הריק'); break; }
        S.scan = 'scanning'; render();
        runScan('fridge').then(function (d) {
          uploadedImage = null;
          if (d.lowQuality) { S.scan = 'lowq'; render(); return; }
          var map = {}; (d.items || []).forEach(function (it) { map[it.name] = it.qty; });
          scannedFridge = map; S.scan = 'result'; render();
        }).catch(function () {
          uploadedImage = null; S.scan = 'camera'; camState = 'idle'; render();
          toast('הזיהוי לא זמין כרגע — נסי שוב בעוד רגע');
        }); break;
      case 'retake': S.darkPhoto = false; S.scan = 'camera'; S.photoUrl = null; uploadedImage = null; camState = 'idle'; render(); break;
      case 'createList':
        missingItems(S.baseline, scannedFridge).forEach(function (m) { addItem(m.name, m.qty, 'מקרר'); });
        S.scanned = true; S.view = null; S.photoUrl = null; S.tab = 'list'; render(); toast('הרשימה נוצרה מהחוסרים'); break;
      case 'rtab': S.recipeTab = v; render(); break;
      case 'addRecipe':
        var r = RECIPES.filter(function (x) { return x.id === v; })[0];
        var miss = recipeStatus(r).filter(function (i) { return !i.have; });
        miss.forEach(function (i) { addItem(i.name, 1, 'מתכון'); });
        render(); toast('נוספו ' + miss.length + ' מצרכים חסרים בלבד'); break;
      case 'have':
        var it = S.list[+v]; S.list.splice(+v, 1); invalidateCart(); render(); toast('"' + it.name + '" הוסר — יש בבית'); break;
      case 'addHabit': addItem(v, 1, 'הרגל'); render(); break;
      case 'buildCart': if (S.list.length) startAgent(); else { S.tab = 'list'; render(); } break;
      case 'approveSub': agent.rows[+v].approved = true; render(); break;
      case 'removeSub':
        var d = agent.rows[+v]; agent.rows.splice(+v, 1);
        S.list = S.list.filter(function (i) { return i.key !== d.item.key; });
        S.lastSavings = agent.rows.reduce(function (s, x) { return s + (x.savings || 0); }, 0); render(); break;
      case 'checkout':
        modal('כאן נגמר הדמו', 'במוצר האמיתי נפתחת העגלה המוכנה באתר הרשת, ואת מאשרת ומשלמת שם בעצמך. הסוכן לא שומר סיסמאות או פרטי אשראי ולא מבצע תשלום.', '<button class="btn" data-a="newCycle">סיימתי — לקנייה הבאה</button>');
        break;
      case 'resetAgent': agent = null; render(); break;
      case 'newCycle': saveOrder(); clearInterval(agentTimer); agent = null; S.list = []; S.scanned = false; S.cartBuilt = false; S.tab = 'home'; render(); toast('מעולה! נתראה בקנייה הבאה'); break;
      case 'toExtension':
        // Stage 6: the Chrome extension fills the real Shufersal cart from the user's own browser (spike: servers are geo-blocked)
        if (!document.documentElement.getAttribute('data-fridgechef-ext')) {
          modal('צריך את תוסף FridgeChef', 'התוסף ממלא את העגלה באתר הרשת (שופרסל, טיב טעם או ויקטורי) מתוך הדפדפן שלך, אחרי שאת מאשרת כל מוצר. הוא לא משלם ולא שומר סיסמאות. הוראות התקנה: בריפו, בתיקייה extension.', '<a class="btn" href="https://github.com/danagreenberg/fridgechef/tree/main/extension" target="_blank" rel="noopener">הוראות התקנה</a>');
          break;
        }
        var extItems = agent.rows.filter(function (d) { return !d.none; }).map(function (d) { return { name: d.item.name, search: d.matched || d.item.key || d.item.name, qty: d.item.qty }; });
        var onAck = function (ev) {
          if (ev.source !== window || !ev.data || ev.data.fc !== 'cart-ok') return;
          window.removeEventListener('message', onAck);
          toast(ev.data.count + ' מוצרים נשלחו לתוסף — ממשיכים ב' + S.store);
        };
        window.addEventListener('message', onAck);
        window.postMessage({ fc: 'cart', store: S.store, items: extItems }, location.origin);
        window.open(EXT_SITES[S.store], '_blank', 'noopener'); // inside the click, so it isn't popup-blocked
        break;
      case 'copyList':
        var text = L.listToText(S.list);
        try { navigator.clipboard.writeText(text).then(function () { toast('הרשימה הועתקה'); }, function () { toast('לא הצלחתי להעתיק'); }); } catch (err) { toast('לא הצלחתי להעתיק'); }
        break;
    }
  });
  root.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('[data-upload]') && t.files && t.files[0]) {
      var file = t.files[0];
      if (S.photoUrl) URL.revokeObjectURL(S.photoUrl);
      S.photoUrl = URL.createObjectURL(file);
      compressImage(S.photoUrl, 1280, 0.8).then(function (img) { uploadedImage = img; render(); })
        .catch(function () { uploadedImage = null; render(); toast('לא הצלחתי לקרוא את התמונה'); });
      render(); toast('התמונה נטענה לסריקה');
    }
  });
  root.addEventListener('submit', function (e) {
    if (e.target.matches('[data-form="auth"]')) {
      e.preventDefault();
      submitAuth(e.target);
      return;
    }
    if (e.target.matches('[data-form="joinHousehold"]')) {
      e.preventDefault();
      submitJoinHousehold(e.target);
      return;
    }
    if (e.target.matches('[data-form="addBase"]')) {
      e.preventDefault();
      var bInp = e.target.querySelector('input'); var bVal = norm(bInp.value);
      if (bVal) {
        var existingBase = detectedBaseline.filter(function (x) { return norm(x.name) === bVal; })[0];
        if (existingBase) existingBase.qty += 1;
        else detectedBaseline.push({ name: bVal, cat: 'כללי', qty: 1 });
        render();
      }
      return;
    }
    if (!e.target.matches('[data-form="add"]')) return;
    e.preventDefault();
    var inp = e.target.querySelector('input'); var val = norm(inp.value);
    if (val) { addItem(val, 1, 'ידני'); render(); var n = root.querySelector('#addItem'); if (n) n.focus(); }
  });
  document.getElementById('resetDemo').addEventListener('click', function () {
    clearInterval(agentTimer); agent = null; S = initial(); S.authDismissed = Boolean(authUser); render();
  });

  // ---------- Auth & Household Sync (Netlify Functions + Netlify Database) ----------
  var HH_KEY = 'fridgechef-household';
  var AUTH_TOKEN_KEY = 'fridgechef-token';
  var AUTH_USER_KEY = 'fridgechef-user';
  function newHouseholdId() {
    return 'hh-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
  }
  var householdId = (function () {
    try {
      var id = localStorage.getItem(HH_KEY);
      if (!id) { id = newHouseholdId(); localStorage.setItem(HH_KEY, id); }
      return id;
    } catch (e) { return 'hh-' + String(Date.now()); }
  })();
  var authToken = (function () { try { return localStorage.getItem(AUTH_TOKEN_KEY) || null; } catch (e) { return null; } })();
  var authUser = (function () { try { var u = localStorage.getItem(AUTH_USER_KEY); return u ? JSON.parse(u) : null; } catch (e) { return null; } })();
  if (authUser && authUser.householdId) { householdId = authUser.householdId; }

  var AUTH_ERRORS = {
    email_taken: 'כבר קיים חשבון עם האימייל הזה. נסי להתחבר.',
    invalid_credentials: 'אימייל או סיסמה שגויים.',
    invalid_email: 'נא להזין כתובת אימייל תקינה.',
    invalid_password: 'הסיסמה חייבת להכיל לפחות 6 תווים.',
    invalid_name: 'נא להזין שם מלא (לפחות 2 תווים).',
    storage_unavailable: 'השרת לא זמין כרגע. נסי שוב בעוד רגע או המשיכי כאורחת.'
  };

  function saveAuth(token, user) {
    authToken = token; authUser = user;
    try {
      if (token && user) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
        householdId = user.householdId;
        localStorage.setItem(HH_KEY, householdId);
      } else {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        localStorage.removeItem(AUTH_USER_KEY);
      }
    } catch (e) {}
  }

  function submitAuth(form) {
    var isReg = S.authMode === 'register';
    var payload = {
      email: (form.email && form.email.value || '').trim(),
      password: (form.password && form.password.value) || ''
    };
    if (isReg) payload.name = (form.name && form.name.value || '').trim();
    S.authBusy = true; S.authError = null; render();
    fetch('/api/auth/' + (isReg ? 'register' : 'login'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-household-id': householdId },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; });
    }).then(function (res) {
      S.authBusy = false;
      if (!res.ok) {
        S.authError = AUTH_ERRORS[res.data.error] || 'שגיאה בהתחברות. נסי שוב.';
        render(); return;
      }
      var switched = res.data.user.householdId !== householdId;
      saveAuth(res.data.token, res.data.user);
      if (switched) { S = initial(); }
      S.view = null; S.authDismissed = true; S.authError = null;
      lastSent = null; syncReady = false;
      render();
      toast((isReg ? 'החשבון נוצר! שלום, ' : 'ברוכה הבאה, ') + res.data.user.name);
      loadHouseholdData();
    }).catch(function () {
      S.authBusy = false;
      S.authError = AUTH_ERRORS.storage_unavailable;
      render();
    });
  }

  function doLogout() {
    var tok = authToken;
    if (tok) {
      fetch('/api/auth/logout', { method: 'POST', headers: { authorization: 'Bearer ' + tok } }).catch(function () {});
    }
    saveAuth(null, null);
    householdId = newHouseholdId();
    try { localStorage.setItem(HH_KEY, householdId); } catch (e) {}
    clearInterval(agentTimer); agent = null; serverHistory = null;
    S = initial(); S.view = 'auth'; S.authDismissed = false;
    lastSent = null; syncReady = false;
    render();
    toast('התנתקת מהחשבון');
  }

  var activeInviteCode = null;
  var householdMembers = null;

  function renderAccountModalBody() {
    var membersHtml = householdMembers && householdMembers.length
      ? '<div style="margin-top:8px"><span class="muted">חברים במשק הבית:</span><div class="chips" style="margin-top:6px">' +
        householdMembers.map(function (m) { return '<span>' + esc(m.name) + '</span>'; }).join('') + '</div></div>'
      : '';
    var inviteHtml = activeInviteCode
      ? '<div class="card" style="background:var(--soft);display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px">' +
        '<span><span class="muted" style="display:block;font-size:11px">קוד הזמנה (תקף ל־7 ימים)</span><b dir="ltr" style="font-size:20px;letter-spacing:3px">' + esc(activeInviteCode) + '</b></span>' +
        '<button type="button" class="mini pop" style="margin:0" data-a="copyInvite" data-v="' + esc(activeInviteCode) + '">העתקה</button></div>'
      : '<button type="button" class="btn pop" style="margin-top:10px" data-a="createInvite">יצירת קוד הזמנה למשק הבית</button>';
    var joinHtml = '<form data-form="joinHousehold" style="display:flex;gap:8px;margin-top:10px">' +
      '<input name="code" dir="ltr" placeholder="קוד הזמנה (6 תווים)" maxlength="12" style="flex:1;height:44px;border:1px solid var(--line);border-radius:12px;padding:0 12px;font-size:15px;text-transform:uppercase" required>' +
      '<button type="submit" class="mini" style="margin:0;height:44px;padding:0 16px;background:var(--dark);color:#fff;border:0;font-weight:700">הצטרפות</button></form>';
    return 'מחוברת בתור <b>' + esc(authUser.name) + '</b><br><span dir="ltr">' + esc(authUser.email) + '</span>' +
      membersHtml + inviteHtml + joinHtml;
  }

  function openAccountModal() {
    var existing = root.querySelector('.modal');
    if (existing) existing.remove();
    if (!authUser) {
      modal('הפרופיל שלי', 'מצב אורחת — הנתונים נשמרים במכשיר זה בלבד. התחברי כדי לסנכרן בין מכשירים ולשתף את משק הבית.',
        '<button class="btn ghost" data-a="rebaseline">עדכון מלאי בסיס (צילום מקרר מלא)</button>' +
        '<button class="btn" data-a="openAuth">התחברות / הרשמה</button>');
      return;
    }
    modal('הפרופיל ומשק הבית', renderAccountModalBody(),
      '<button class="btn ghost" data-a="rebaseline">עדכון מלאי בסיס (צילום מקרר מלא)</button>' +
      '<button class="btn" data-a="logout">התנתקות מהחשבון</button>');
    if (authToken) {
      fetch('/api/auth/members', { headers: { authorization: 'Bearer ' + authToken } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && Array.isArray(d.members)) {
            householdMembers = d.members;
            var p = root.querySelector('.modal .box > p');
            if (p) p.innerHTML = renderAccountModalBody();
          }
        }).catch(function () {});
    }
  }

  function createHouseholdInvite() {
    if (!authToken) return;
    fetch('/api/auth/invite', { method: 'POST', headers: { authorization: 'Bearer ' + authToken } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) {
        activeInviteCode = d.code;
        var p = root.querySelector('.modal .box > p');
        if (p) p.innerHTML = renderAccountModalBody();
        toast('נוצר קוד הזמנה: ' + d.code);
      }).catch(function () { toast('לא הצלחתי ליצור קוד הזמנה כרגע'); });
  }

  function submitJoinHousehold(form) {
    if (!authToken) return;
    var code = (form.code && form.code.value || '').trim().toUpperCase();
    if (!code) return;
    fetch('/api/auth/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + authToken },
      body: JSON.stringify({ code: code })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, data: d }; });
    }).then(function (res) {
      if (!res.ok) {
        var msg = res.data.error === 'invite_not_found_or_expired' ? 'קוד ההזמנה לא נמצא או שפג תוקפו' : 'קוד הזמנה לא תקין';
        toast(msg); return;
      }
      saveAuth(authToken, res.data.user);
      activeInviteCode = null; householdMembers = null;
      S = initial(); S.authDismissed = true;
      lastSent = null; syncReady = false;
      render();
      toast('הצטרפת למשק הבית המשותף!');
      loadHouseholdData();
    }).catch(function () { toast('שגיאה בחיבור לשרת'); });
  }

  var syncReady = false, lastSent = null, syncTimer = null;
  function setSync(state) {
    var el = document.getElementById('syncStatus');
    if (el) el.textContent = { cloud: 'הרשימה נשמרת ב־Netlify Database ✓', local: 'מצב מקומי — הרשימה נשמרת בדפדפן', saving: 'שומר…' }[state] || '';
  }
  function listPayload() { return JSON.stringify({ items: S.list.map(function (i) { return { name: i.name, qty: i.qty, sources: i.sources }; }) }); }
  function api(method, body, path) {
    var headers = { 'content-type': 'application/json', 'x-household-id': householdId };
    if (authToken) headers.authorization = 'Bearer ' + authToken;
    return fetch(path || '/api/list', { method: method, headers: headers, body: body })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function scheduleSync() {
    if (!syncReady) return;
    var body = listPayload();
    if (body === lastSent) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      setSync('saving');
      api('PUT', body).then(function () { lastSent = body; setSync('cloud'); }).catch(function () { setSync('local'); });
    }, 600);
  }

  var serverHistory = null; // habit history learned from this household's saved orders
  function itemsPayload(items) { return JSON.stringify({ items: items.map(function (i) { return { name: i.name, qty: i.qty, cat: i.cat, sources: i.sources }; }) }); }
  function saveBaseline() {
    if (!S.baseline.length) return;
    var body = JSON.parse(itemsPayload(S.baseline)); body.store = S.store; // preferred store (Or, PR #2)
    api('PUT', JSON.stringify(body), '/api/baseline').catch(function () { setSync('local'); });
  }
  function loadHistory() {
    api('GET', undefined, '/api/orders').then(function (d) {
      serverHistory = d.orders > 0 ? d.history : null;
      render();
    }).catch(function () {});
  }
  function saveOrder() {
    if (!S.list.length) return;
    var body = JSON.stringify({ store: S.store, items: S.list.map(function (i) { return { name: i.name, qty: i.qty }; }) });
    api('POST', body, '/api/orders').then(loadHistory).catch(function () { setSync('local'); });
  }
   function loadHouseholdData() {
    api('GET').then(function (data) {
      syncReady = true;
      if (data.items.length) { S.list = data.items; lastSent = listPayload(); render(); }
      else { scheduleSync(); }
      setSync('cloud');
    }).catch(function () { setSync('local'); });
    api('GET', undefined, '/api/baseline').then(function (d) {
      if (d.items.length) {
        if (STORES.indexOf(d.store) >= 0) S.store = d.store;
        S.baseline = d.items.map(function (b) { return { name: b.name, cat: b.cat, qty: b.qty }; });
        if (!S.onboarded) { S.onboarded = true; S.tab = 'home'; }
        render();
      } else if (S.onboarded) { saveBaseline(); }
    }).catch(function () {});
    loadHistory();
  }

  if (authToken) {
    fetch('/api/auth/me', { headers: { authorization: 'Bearer ' + authToken } })
      .then(function (r) { if (r.status === 401) { saveAuth(null, null); render(); return null; } return r.ok ? r.json() : null; })
      .then(function (d) { if (d && d.user) { saveAuth(authToken, d.user); render(); } })
      .catch(function () {});
  }
  loadHouseholdData();
  api('GET', undefined, '/api/recipes').then(function (d) {
    if (d.recipes && d.recipes.length) { RECIPES = d.recipes; render(); }
  }).catch(function () {});

  render();
})();
