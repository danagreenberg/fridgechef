// POST /api/match — the Chrome extension sends real store search results; the AI agent picks
// the right product per item. No household data involved; codes are validated against the input.
import { bad } from './list-api.mjs';

export const MAX_ITEMS = 40;
export const MAX_CANDIDATES = 12;

export function validateMatch(body) {
  if (!body || !Array.isArray(body.items) || !body.items.length || body.items.length > MAX_ITEMS) return { error: 'invalid_items' };
  const items = [];
  for (const it of body.items) {
    const name = typeof it?.name === 'string' ? it.name.trim().slice(0, 80) : '';
    if (!name || !Array.isArray(it.candidates)) return { error: 'invalid_items' };
    const candidates = it.candidates.slice(0, MAX_CANDIDATES)
      .filter((c) => c && typeof c.code === 'string' && typeof c.name === 'string')
      .map((c) => ({ code: c.code.slice(0, 40), name: c.name.slice(0, 120), price: Number(c.price) || 0 }));
    if (candidates.length) items.push({ name, candidates });
  }
  return { items };
}

/** picker: async (items) → [{ name, code }] (already validated) — or null when no AI provider. */
export function createMatchHandler(picker) {
  return async (req) => {
    if (req.method !== 'POST') return bad('method_not_allowed', 405);
    let body;
    try { body = await req.json(); } catch { return bad('invalid_json'); }
    const v = validateMatch(body);
    if (v.error) return bad(v.error, 422);
    if (!picker || !v.items.length) return Response.json({ picks: [], source: 'none' });
    try {
      return Response.json({ picks: await picker(v.items), source: 'ai' });
    } catch (e) {
      console.error('match agent error', e);
      return Response.json({ picks: [], source: 'unavailable' }); // extension falls back to its own matching
    }
  };
}
