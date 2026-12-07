import { describe, it, expect } from 'vitest';
import {
  createRecipesHandler,
  createCartHandler,
  catalogForStore,
  RECIPES
} from '../netlify/functions/lib/catalog-api.mjs';

const HH = 'hh-12345678';
const req = (path, method, body, hh = HH) =>
  new Request('http://x' + path, {
    method,
    headers: hh ? { 'x-household-id': hh, 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('/api/recipes handler', () => {
  it('returns recipes on GET and 405 on other methods', async () => {
    const h = createRecipesHandler();
    const res = await h(req('/api/recipes', 'GET'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recipes: RECIPES });
    expect((await h(req('/api/recipes', 'POST', {}))).status).toBe(405);
  });
});

describe('/api/cart handler', () => {
  it('enforces auth (401), method (405), JSON (400), and validation (422)', async () => {
    const h = createCartHandler();
    expect((await h(req('/api/cart', 'POST', { items: [{ name: 'חלב 3%', qty: 1 }] }, null))).status).toBe(401);
    expect((await h(req('/api/cart', 'GET'))).status).toBe(405);
    expect((await h(req('/api/cart', 'POST', '{bad'))).status).toBe(400);
    expect((await h(req('/api/cart', 'POST', { items: 'nope' }))).status).toBe(422);
    expect((await h(req('/api/cart', 'POST', { items: [] }))).status).toBe(422);
    expect((await h(req('/api/cart', 'POST', { store: 'חנות לא קיימת', items: [{ name: 'חלב 3%', qty: 1 }] }))).status).toBe(422);
  });

  it('scores deals, applies promos and substitutions, and adjusts prices per store', async () => {
    const h = createCartHandler();
    const res = await h(req('/api/cart', 'POST', {
      items: [
        { name: 'יוגורט', qty: 4 },
        { name: 'גבינה צהובה', qty: 1 }
      ]
    }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.store).toBe('שופרסל אונליין');
    expect(data.rows).toHaveLength(2);
    expect(data.rows[0].promo).toBe('4 ב־₪12');
    expect(data.rows[1].sub).toBe(true);
    expect(data.totalSavings).toBe(4.8);
    expect(data.totalCost).toBe(26.5);

    const ramiRes = await h(req('/api/cart', 'POST', {
      store: 'רמי לוי',
      items: [{ name: 'חלב 3%', qty: 2 }]
    }));
    const rami = await ramiRes.json();
    expect(rami.store).toBe('רמי לוי');
    expect(rami.totalCost).toBeLessThan(13);
    expect(catalogForStore('ויקטורי')['יוגורט'][0].promo.price).toBeLessThan(12);
  });
});
