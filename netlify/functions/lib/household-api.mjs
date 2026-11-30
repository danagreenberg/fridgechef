// Request handling for the household's saved data (stage 3 — data only, no photos).
//   /api/baseline  GET / PUT  — the "full fridge" baseline inventory
//   /api/orders    GET / POST — finished shopping rounds → habit history
// Storage is injected so the handlers are unit-testable without a database.
import { HOUSEHOLD_RE, bad, validateItems } from './list-api.mjs';
import { historyFromOrders } from '../../../site/logic.js';

function guarded(run) {
  return async (req) => {
    const householdId = req.headers.get('x-household-id') || '';
    if (!HOUSEHOLD_RE.test(householdId)) return bad('missing_or_invalid_household', 401);
    try {
      return await run(req, householdId);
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

/** store: { getBaseline(h), replaceBaseline(h, items) } */
export function createBaselineHandler(store) {
  return guarded(async (req, h) => {
    if (req.method === 'GET') return Response.json({ items: await store.getBaseline(h) });
    if (req.method === 'PUT') {
      const r = await readItems(req);
      if (r.response) return r.response;
      await store.replaceBaseline(h, r.items);
      return Response.json({ items: r.items });
    }
    return bad('method_not_allowed', 405);
  });
}

/** store: { listOrders(h) → [{ createdAt, items }], addOrder(h, { store, items }) → { id, createdAt } } */
export function createOrdersHandler(store, now = () => new Date()) {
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
  });
}
