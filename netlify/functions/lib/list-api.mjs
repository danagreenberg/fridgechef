// Pure request handling for /api/list — no DB import, so it is unit-testable.
// The storage is injected: { getItems(householdId), replaceItems(householdId, items) }.
import { norm } from '../../../site/logic.js';
import { resolveHousehold } from './auth-api.mjs';

export const SOURCES = ['מקרר', 'ידני', 'הרגל', 'מתכון'];
export const MAX_ITEMS = 200;
export const HOUSEHOLD_RE = /^[a-z0-9-]{8,64}$/i;

export const bad = (error, status = 400) => Response.json({ error }, { status });

/** Validate + normalize a list sent by the client. Returns { items } or { error }. */
export function validateItems(body) {
  if (!body || !Array.isArray(body.items)) return { error: 'items_must_be_array' };
  if (body.items.length > MAX_ITEMS) return { error: 'too_many_items' };
  const seen = new Map();
  for (const raw of body.items) {
    const key = norm(raw && raw.name);
    if (!key || key.length > 80) return { error: 'invalid_name' };
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { error: 'invalid_qty' };
    const sources = Array.isArray(raw.sources) ? raw.sources.filter((s) => SOURCES.includes(s)) : [];
    const prev = seen.get(key);
    if (prev) { // same rule as logic.addItem: merge duplicates, keep max qty
      prev.qty = Math.max(prev.qty, qty);
      sources.forEach((s) => { if (!prev.sources.includes(s)) prev.sources.push(s); });
    } else {
      const item = { key, name: key, qty, sources: [...new Set(sources)] };
      if (typeof raw.cat === 'string' && raw.cat.trim()) item.cat = raw.cat.trim().slice(0, 40);
      seen.set(key, item);
    }
  }
  return { items: [...seen.values()] };
}

export function createListHandler(store, authStore = null) {
  return async (req) => {
    try {
      const auth = await resolveHousehold(req, authStore);
      if (auth.response) return auth.response;
      const householdId = auth.householdId;
      if (req.method === 'GET') {
        return Response.json({ items: await store.getItems(householdId) });
      }
      if (req.method === 'PUT') {
        let body;
        try { body = await req.json(); } catch { return bad('invalid_json'); }
        const v = validateItems(body);
        if (v.error) return bad(v.error, 422);
        await store.replaceItems(householdId, v.items);
        return Response.json({ items: v.items });
      }
      return bad('method_not_allowed', 405);
    } catch (e) {
      console.error('list api error', e);
      return bad('storage_unavailable', 503);
    }
  };
}
