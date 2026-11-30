// Pure request handling for /api/baseline — no DB import, so it is unit-testable.
// Storage is injected: { getBaseline(householdId), saveBaseline(householdId, store, items) }.
import { norm } from '../../../site/logic.js';

export const STORES = ['שופרסל אונליין', 'רמי לוי', 'ויקטורי'];
export const DEFAULT_STORE = STORES[0];
export const DEFAULT_CAT = 'כללי';
export const MAX_ITEMS = 200;
const HOUSEHOLD_RE = /^[a-z0-9-]{8,64}$/i;

const bad = (error, status = 400) => Response.json({ error }, { status });

/** Validate + normalize household store and baseline items. Returns { store, items } or { error }. */
export function validateBaseline(body) {
  if (!body || !Array.isArray(body.items)) return { error: 'items_must_be_array' };
  if (body.items.length > MAX_ITEMS) return { error: 'too_many_items' };

  const store = body.store === undefined ? DEFAULT_STORE : body.store;
  if (typeof store !== 'string' || !STORES.includes(store)) return { error: 'invalid_store' };

  const seen = new Map();
  for (const raw of body.items) {
    const name = norm(raw && raw.name);
    if (!name || name.length > 80) return { error: 'invalid_name' };
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: 'invalid_qty' };
    const cat = norm(raw && raw.cat) || DEFAULT_CAT;
    if (cat.length > 40) return { error: 'invalid_cat' };

    const prev = seen.get(name);
    if (prev) {
      prev.qty = Math.max(prev.qty, qty);
      if (prev.cat === DEFAULT_CAT && cat !== DEFAULT_CAT) prev.cat = cat;
    } else {
      seen.set(name, { name, cat, qty });
    }
  }
  return { store, items: [...seen.values()] };
}

export function createBaselineHandler(store) {
  return async (req) => {
    const householdId = req.headers.get('x-household-id') || '';
    if (!HOUSEHOLD_RE.test(householdId)) return bad('missing_or_invalid_household', 401);
    try {
      if (req.method === 'GET') {
        const data = await store.getBaseline(householdId);
        return Response.json({
          store: data && STORES.includes(data.store) ? data.store : DEFAULT_STORE,
          items: data && Array.isArray(data.items) ? data.items : []
        });
      }
      if (req.method === 'PUT') {
        let body;
        try { body = await req.json(); } catch { return bad('invalid_json'); }
        const v = validateBaseline(body);
        if (v.error) return bad(v.error, 422);
        await store.saveBaseline(householdId, v.store, v.items);
        return Response.json({ store: v.store, items: v.items });
      }
      return bad('method_not_allowed', 405);
    } catch (e) {
      console.error('baseline api error', e);
      return bad('storage_unavailable', 503);
    }
  };
}
