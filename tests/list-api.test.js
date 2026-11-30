import { describe, it, expect, vi } from 'vitest';
import { createListHandler, validateItems, MAX_ITEMS } from '../netlify/functions/lib/list-api.mjs';

const HH = 'hh-12345678';
function memoryStore() {
  const data = new Map();
  return {
    data,
    getItems: async (h) => data.get(h) || [],
    replaceItems: async (h, items) => { data.set(h, items); }
  };
}
const req = (method, body, hh = HH) =>
  new Request('http://x/api/list', {
    method,
    headers: hh ? { 'x-household-id': hh, 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('validateItems', () => {
  it('normalizes and merges duplicates (max qty, unique sources)', () => {
    const v = validateItems({ items: [
      { name: '  חלב ', qty: 1, sources: ['מקרר'] },
      { name: 'חלב', qty: 2, sources: ['ידני', 'מקרר', 'hack'] }
    ] });
    expect(v.items).toEqual([{ key: 'חלב', name: 'חלב', qty: 2, sources: ['מקרר', 'ידני'] }]);
  });
  it('rejects bad shapes', () => {
    expect(validateItems(null).error).toBe('items_must_be_array');
    expect(validateItems({ items: [{ name: '', qty: 1 }] }).error).toBe('invalid_name');
    expect(validateItems({ items: [{ name: 'x'.repeat(81), qty: 1 }] }).error).toBe('invalid_name');
    expect(validateItems({ items: [{ name: 'חלב', qty: 0 }] }).error).toBe('invalid_qty');
    expect(validateItems({ items: [{ name: 'חלב', qty: 1.5 }] }).error).toBe('invalid_qty');
    const many = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({ name: 'p' + i, qty: 1 }));
    expect(validateItems({ items: many }).error).toBe('too_many_items');
  });
  it('drops non-array sources', () => {
    expect(validateItems({ items: [{ name: 'ביצים', qty: 1, sources: 'x' }] }).items[0].sources).toEqual([]);
  });
});

describe('/api/list handler', () => {
  it('requires a valid household id (401)', async () => {
    const h = createListHandler(memoryStore());
    expect((await h(req('GET', undefined, null))).status).toBe(401);
    expect((await h(req('GET', undefined, 'bad id!'))).status).toBe(401);
  });
  it('PUT then GET round-trips, isolated per household', async () => {
    const s = memoryStore();
    const h = createListHandler(s);
    const put = await h(req('PUT', { items: [{ name: 'קוטג׳', qty: 2, sources: ['מקרר'] }] }));
    expect(put.status).toBe(200);
    expect((await (await h(req('GET'))).json()).items).toHaveLength(1);
    expect((await (await h(req('GET', undefined, 'other-household'))).json()).items).toEqual([]);
  });
  it('422 on invalid list, 400 on invalid JSON, 405 on other methods', async () => {
    const h = createListHandler(memoryStore());
    expect((await h(req('PUT', { items: 'nope' }))).status).toBe(422);
    expect((await h(req('PUT', '{oops'))).status).toBe(400);
    expect((await h(req('DELETE'))).status).toBe(405);
  });
  it('503 when storage fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = createListHandler({ getItems: async () => { throw new Error('db down'); }, replaceItems: async () => {} });
    expect((await h(req('GET'))).status).toBe(503);
  });
});
