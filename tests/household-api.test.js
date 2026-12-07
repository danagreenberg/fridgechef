import { describe, it, expect, vi } from 'vitest';
import { createBaselineHandler, createOrdersHandler } from '../netlify/functions/lib/household-api.mjs';
import { historyFromOrders, habitSuggestions } from '../site/logic.js';

const HH = 'hh-12345678';
const req = (method, body, hh = HH) =>
  new Request('http://x/api', {
    method,
    headers: hh ? { 'x-household-id': hh } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('historyFromOrders (habit data from saved orders)', () => {
  const day = (d) => new Date(Date.UTC(2026, 10, d)).toISOString();
  it('counts orders per item, average interval and days since last', () => {
    const h = historyFromOrders([
      { createdAt: day(1), items: [{ name: 'נייר סופג' }, { name: 'חלב' }] },
      { createdAt: day(15), items: [{ name: 'נייר סופג' }, { name: 'נייר סופג ' }] },
      { createdAt: day(29), items: [{ name: 'נייר סופג' }] }
    ], new Date(Date.UTC(2026, 10, 30)));
    expect(h.find((x) => x.name === 'נייר סופג')).toEqual({ name: 'נייר סופג', times: 3, avgDays: 14, daysSince: 1 });
    expect(h.find((x) => x.name === 'חלב')).toEqual({ name: 'חלב', times: 1, avgDays: 0, daysSince: 29 });
  });
  it('skips bad dates and empty names; feeds habitSuggestions (TC-02)', () => {
    const h = historyFromOrders([
      { createdAt: 'not a date', items: [{ name: 'x' }] },
      { createdAt: day(1), items: [{ name: 'נייר סופג' }, { name: '' }] },
      { createdAt: day(15) },
      { createdAt: day(15), items: [{ name: 'נייר סופג' }] }
    ], new Date(Date.UTC(2026, 10, 30)));
    expect(h).toEqual([{ name: 'נייר סופג', times: 2, avgDays: 14, daysSince: 15 }]);
    expect(habitSuggestions(h, []).map((x) => x.name)).toEqual(['נייר סופג']);
  });
});

describe('/api/baseline', () => {
  const mem = () => {
    const m = new Map(), shops = new Map();
    return {
      getBaseline: async (h) => (m.has(h) ? { store: shops.get(h), items: m.get(h) } : null),
      replaceBaseline: async (h, i, s) => { m.set(h, i); if (s) shops.set(h, s); }
    };
  };
  it('PUT then GET keeps name, qty and category; default store until one is chosen', async () => {
    const h = createBaselineHandler(mem());
    expect(await (await h(req('GET'))).json()).toEqual({ store: 'שופרסל אונליין', items: [] });
    const put = await h(req('PUT', { items: [{ name: 'חלב 3%', qty: 2, cat: ' חלב וביצים ' }, { name: 'גזר', qty: 1, cat: '' }] }));
    expect(put.status).toBe(200);
    const got = await (await h(req('GET'))).json();
    expect(got.store).toBe('שופרסל אונליין');
    expect(got.items).toEqual([
      { key: 'חלב 3%', name: 'חלב 3%', qty: 2, sources: [], cat: 'חלב וביצים' },
      { key: 'גזר', name: 'גזר', qty: 1, sources: [] }
    ]);
  });
  it('saves the preferred store and rejects unknown ones (Or, PR #2)', async () => {
    const h = createBaselineHandler(mem());
    expect((await h(req('PUT', { store: 'רמי לוי', items: [{ name: 'גזר', qty: 1 }] }))).status).toBe(200);
    expect((await (await h(req('GET'))).json()).store).toBe('רמי לוי');
    expect((await h(req('PUT', { items: [{ name: 'גזר', qty: 2 }] }))).status).toBe(200);
    expect((await (await h(req('GET'))).json()).store).toBe('רמי לוי');
    const bad = await h(req('PUT', { store: 'סופר לא קיים', items: [] }));
    expect(bad.status).toBe(422);
    expect((await bad.json()).error).toBe('invalid_store');
  });
  it('401 / 400 / 422 / 405', async () => {
    const h = createBaselineHandler(mem());
    expect((await h(req('GET', undefined, null))).status).toBe(401);
    expect((await h(req('PUT', '{oops'))).status).toBe(400);
    expect((await h(req('PUT', { items: [{ name: 'x', qty: 100 }] }))).status).toBe(422);
    expect((await h(req('DELETE'))).status).toBe(405);
  });
});

describe('/api/orders', () => {
  function mem() {
    const orders = [];
    return {
      orders,
      listOrders: async (h) => orders.filter((o) => o.h === h),
      addOrder: async (h, o) => { orders.push({ h, createdAt: '2026-11-01T00:00:00Z', ...o }); return { id: orders.length, items: o.items.length }; }
    };
  }
  it('POST saves a round (201), GET returns habit history', async () => {
    const s = mem();
    const h = createOrdersHandler(s, () => new Date('2026-11-30T00:00:00Z'));
    const r = await h(req('POST', { store: ' שופרסל ', items: [{ name: 'קפה', qty: 1 }] }));
    expect(r.status).toBe(201);
    expect(s.orders[0].store).toBe('שופרסל');
    const g = await (await h(req('GET'))).json();
    expect(g).toEqual({ orders: 1, history: [{ name: 'קפה', times: 1, avgDays: 0, daysSince: 29 }] });
    expect((await (await h(req('GET', undefined, 'other-household'))).json()).orders).toBe(0);
  });
  it('rejects empty orders and bad input; 503 on storage failure', async () => {
    const h = createOrdersHandler(mem());
    expect((await h(req('POST', { items: [] }))).status).toBe(422);
    expect((await h(req('POST', { items: [{ name: 'קפה', qty: 1 }], store: 5 }))).status).toBe(201);
    expect((await h(req('POST', 'nope'))).status).toBe(400);
    expect((await h(req('POST', { items: [{ name: '', qty: 1 }] }))).status).toBe(422);
    expect((await h(req('PATCH'))).status).toBe(405);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = createOrdersHandler({ listOrders: async () => { throw new Error('down'); } });
    expect((await broken(req('GET'))).status).toBe(503);
  });
  it('default clock is used when none is given', async () => {
    const h = createOrdersHandler(mem());
    expect((await h(req('GET'))).status).toBe(200);
  });
});

describe('habit rule guard', () => {
  it('two orders on the same day are not a habit yet (avgDays 0)', () => {
    expect(habitSuggestions([{ name: 'נייר סופג', times: 2, avgDays: 0, daysSince: 0 }], [])).toEqual([]);
  });
});
