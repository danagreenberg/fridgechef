import { describe, it, expect, vi } from 'vitest';
import {
  createBaselineHandler,
  validateBaseline,
  DEFAULT_STORE,
  DEFAULT_CAT,
  MAX_ITEMS
} from '../netlify/functions/lib/baseline-api.mjs';

const HH = 'hh-12345678';
function memoryStore() {
  const data = new Map();
  return {
    data,
    getBaseline: async (h) => data.get(h) || null,
    saveBaseline: async (h, store, items) => { data.set(h, { store, items }); }
  };
}
const req = (method, body, hh = HH) =>
  new Request('http://x/api/baseline', {
    method,
    headers: hh ? { 'x-household-id': hh, 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('validateBaseline', () => {
  it('normalizes names, defaults store/cat, and merges duplicates (max qty + non-default cat)', () => {
    const v = validateBaseline({
      items: [
        { name: '  חלב 3% ', qty: 1 },
        { name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 },
        { name: 'חלב 3%', cat: 'אחר', qty: 1 }
      ]
    });
    expect(v).toEqual({
      store: DEFAULT_STORE,
      items: [{ name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 }]
    });
  });

  it('accepts valid store and defaults blank category to כללי', () => {
    const v = validateBaseline({
      store: 'רמי לוי',
      items: [{ name: 'ביצים L', cat: '   ', qty: 1 }]
    });
    expect(v).toEqual({
      store: 'רמי לוי',
      items: [{ name: 'ביצים L', cat: DEFAULT_CAT, qty: 1 }]
    });
  });

  it('rejects bad shapes and out-of-range values', () => {
    expect(validateBaseline(null).error).toBe('items_must_be_array');
    expect(validateBaseline({ items: 'nope' }).error).toBe('items_must_be_array');
    expect(validateBaseline({ store: 'חנות לא מוכרת', items: [] }).error).toBe('invalid_store');
    expect(validateBaseline({ store: 123, items: [] }).error).toBe('invalid_store');
    expect(validateBaseline({ items: [{ name: '', qty: 1 }] }).error).toBe('invalid_name');
    expect(validateBaseline({ items: [{ name: 'x'.repeat(81), qty: 1 }] }).error).toBe('invalid_name');
    expect(validateBaseline({ items: [{ name: 'חלב', qty: 0 }] }).error).toBe('invalid_qty');
    expect(validateBaseline({ items: [{ name: 'חלב', qty: 100 }] }).error).toBe('invalid_qty');
    expect(validateBaseline({ items: [{ name: 'חלב', qty: 1.5 }] }).error).toBe('invalid_qty');
    expect(validateBaseline({ items: [{ name: 'חלב', cat: 'א'.repeat(41), qty: 1 }] }).error).toBe('invalid_cat');
    const many = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({ name: 'p' + i, qty: 1 }));
    expect(validateBaseline({ items: many }).error).toBe('too_many_items');
  });
});

describe('/api/baseline handler', () => {
  it('requires a valid household id (401)', async () => {
    const h = createBaselineHandler(memoryStore());
    expect((await h(req('GET', undefined, null))).status).toBe(401);
    expect((await h(req('GET', undefined, 'bad id!'))).status).toBe(401);
  });

  it('GET returns default store and empty items for a new household', async () => {
    const h = createBaselineHandler(memoryStore());
    const res = await h(req('GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ store: DEFAULT_STORE, items: [] });
  });

  it('PUT then GET round-trips, isolated per household', async () => {
    const s = memoryStore();
    const h = createBaselineHandler(s);
    const put = await h(req('PUT', {
      store: 'ויקטורי',
      items: [{ name: 'מלפפונים', cat: 'ירקות ופירות', qty: 6 }]
    }));
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({
      store: 'ויקטורי',
      items: [{ name: 'מלפפונים', cat: 'ירקות ופירות', qty: 6 }]
    });

    const get = await h(req('GET'));
    expect(await get.json()).toEqual({
      store: 'ויקטורי',
      items: [{ name: 'מלפפונים', cat: 'ירקות ופירות', qty: 6 }]
    });

    const other = await h(req('GET', undefined, 'other-household'));
    expect(await other.json()).toEqual({ store: DEFAULT_STORE, items: [] });
  });

  it('422 on invalid payload, 400 on invalid JSON, 405 on other methods', async () => {
    const h = createBaselineHandler(memoryStore());
    expect((await h(req('PUT', { store: 'לא קיים', items: [] }))).status).toBe(422);
    expect((await h(req('PUT', '{oops'))).status).toBe(400);
    expect((await h(req('DELETE'))).status).toBe(405);
  });

  it('503 when storage fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = createBaselineHandler({
      getBaseline: async () => { throw new Error('db down'); },
      saveBaseline: async () => {}
    });
    expect((await h(req('GET'))).status).toBe(503);
  });
});
