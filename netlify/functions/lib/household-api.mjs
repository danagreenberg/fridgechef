// Request handling for the household's saved data (stage 3 — data only, no photos).
//   /api/baseline  GET / PUT  — the "full fridge" baseline inventory + preferred store
//   /api/orders    GET / POST — finished shopping rounds → habit history
// Storage is injected so the handlers are unit-testable without a database.
import { bad, validateItems } from './list-api.mjs';
import { resolveHousehold } from './auth-api.mjs';
import { historyFromOrders } from '../../../site/logic.js';

function guarded(run, authStore = null) {
  return async (req) => {
    try {
      const auth = await resolveHousehold(req, authStore);
      if (auth.response) return auth.response;
      return await run(req, auth.householdId);
    } catch (e) {
      console.error('household api error', e);
      return bad('storage_unavailable', 503);
    }
  };
}

async function readItems(req) {
  let body;
  try { body = await req.json(); } catch { return { response: bad('invalid_json') }; }
  const v = validateItems(body);
  if (v.error) return { response: bad(v.error, 422) };
  return { items: v.items, body };
}

export const STORES = ['שופרסל אונליין', 'רמי לוי', 'ויקטורי', 'טיב טעם'];
export const DEFAULT_STORE = STORES[0];

/**
 * store: { getBaseline(h) → { store, items }, replaceBaseline(h, items, storeName | null) }
 * The preferred store is optional on PUT: omitted → left unchanged. (Idea and first version: Or, PR #2.)
 */
export function createBaselineHandler(store, authStore = null) {
  return guarded(async (req, h) => {
    if (req.method === 'GET') {
      const data = (await store.getBaseline(h)) || {};
      return Response.json({
        store: STORES.includes(data.store) ? data.store : DEFAULT_STORE,
        items: Array.isArray(data.items) ? data.items : []
      });
    }
    if (req.method === 'PUT') {
      const r = await readItems(req);
      if (r.response) return r.response;
      const shop = r.body.store;
      if (shop !== undefined && !STORES.includes(shop)) return bad('invalid_store', 422);
      await store.replaceBaseline(h, r.items, shop ?? null);
      return Response.json({ store: shop ?? null, items: r.items });
    }
    return bad('method_not_allowed', 405);
  }, authStore);
}

/** store: { listOrders(h) → [{ createdAt, items }], addOrder(h, { store, items }) → { id, createdAt } } */
export function createOrdersHandler(store, now = () => new Date(), authStore = null) {
  return guarded(async (req, h) => {
    if (req.method === 'GET') {
      const orders = await store.listOrders(h);
      return Response.json({ orders: orders.length, history: historyFromOrders(orders, now()) });
    }
    if (req.method === 'POST') {
      const r = await readItems(req);
      if (r.response) return r.response;
      if (!r.items.length) return bad('empty_order', 422);
      const shop = typeof r.body.store === 'string' ? r.body.store.trim().slice(0, 40) : '';
      const saved = await store.addOrder(h, { store: shop, items: r.items });
      return Response.json(saved, { status: 201 });
    }
    return bad('method_not_allowed', 405);
  }, authStore);
}
