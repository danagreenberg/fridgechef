// Pure request handling for /api/recipes and /api/cart (Stage 4).
// Moves recipe catalog, store pricing/promos, and best-value cart scoring to the server.
import { bestDeal, totalSavings } from '../../../site/logic.js';
import { HOUSEHOLD_RE, bad, validateItems } from './list-api.mjs';
import { STORES, DEFAULT_STORE } from './household-api.mjs';

export const RECIPES = [
  { id: 'pasta', title: 'פסטה שמנת פטריות', minutes: 20, ing: ['חמאה', 'פרמזן', 'שמנת לבישול', 'פטריות', 'פסטה פנה'] },
  { id: 'shakshuka', title: 'שקשוקה', minutes: 25, ing: ['ביצים L', 'עגבניות שרי', 'בצל', 'פלפל אדום'] },
  { id: 'salad', title: 'סלט ירקות', minutes: 10, ing: ['מלפפונים', 'עגבניות שרי', 'לימון'] }
];

export const BASE_CATALOG = {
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

const STORE_FACTOR = {
  'שופרסל אונליין': 1,
  'רמי לוי': 0.94,
  'ויקטורי': 0.97,
  'טיב טעם': 1.06
};

const round2 = (n) => Math.round(n * 100) / 100;

export function catalogForStore(storeName) {
  const factor = STORE_FACTOR[storeName] ?? 1;
  if (factor === 1) return BASE_CATALOG;
  const out = {};
  for (const [key, cands] of Object.entries(BASE_CATALOG)) {
    out[key] = cands.map((c) => ({
      ...c,
      p: round2(c.p * factor),
      ...(c.promo ? { promo: { qty: c.promo.qty, price: round2(c.promo.price * factor) } } : {})
    }));
  }
  return out;
}

export function createRecipesHandler() {
  return async (req) => {
    if (req.method !== 'GET') return bad('method_not_allowed', 405);
    return Response.json({ recipes: RECIPES });
  };
}

/**
 * matcher (optional): the AI product-matching agent — async (names, catalogKeys) → Map(name → key).
 * Items the catalog already knows never go to the AI; prices and promos are always computed in code.
 */
export function createCartHandler(matcher = null) {
  return async (req) => {
    const householdId = req.headers.get('x-household-id') || '';
    if (!HOUSEHOLD_RE.test(householdId)) return bad('missing_or_invalid_household', 401);
    if (req.method !== 'POST') return bad('method_not_allowed', 405);

    let body;
    try { body = await req.json(); } catch { return bad('invalid_json'); }
    const v = validateItems(body);
    if (v.error) return bad(v.error, 422);
    if (!v.items.length) return bad('empty_list', 422);

    const store = body.store === undefined ? DEFAULT_STORE : body.store;
    if (typeof store !== 'string' || !STORES.includes(store)) return bad('invalid_store', 422);

    const catalog = catalogForStore(store);
    let matched = new Map();
    const unknown = v.items.filter((i) => !catalog[i.key]).map((i) => i.key);
    if (matcher && unknown.length) {
      try {
        matched = await matcher(unknown, Object.keys(catalog));
      } catch (e) {
        console.error('product matcher unavailable', e); // fall back to the plain catalog lookup
      }
    }
    const rows = v.items.map((item) => {
      const key = matched.get(item.key);
      if (!key) return bestDeal(item, catalog);
      // AI matches are suggestions: flagged as a substitution so the shopper approves them in the cart
      return { ...bestDeal({ ...item, key }, catalog), item, matched: key, matchedBy: 'ai', sub: true };
    });
    const totalCost = round2(rows.reduce((sum, r) => sum + (r.cost || 0), 0));
    const savings = round2(totalSavings(rows));

    return Response.json({ store, rows, totalCost, totalSavings: savings, aiMatched: matched.size });
  };
}
