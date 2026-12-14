import { describe, it, expect, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import '../extension/lib/match.js';
import { createMatchHandler, validateMatch } from '../netlify/functions/lib/match-api.mjs';
import { storePicker } from '../netlify/functions/lib/ai/agents.mjs';

const M = globalThis.FCMatch;
const post = (body) => new Request('http://x/api/match', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('extension matching (real-search cases from the spike)', () => {
  it('cooking cream: oil and sauces do not match', () => {
    const cands = [
      { code: 'a', name: 'שמן קנולה אורגני', price: 38.9 },
      { code: 'b', name: 'רוטב רוזה מסקרפונה', price: 24.9 },
      { code: 'c', name: 'שמנת לבישול 15%', price: 5.9 }
    ];
    expect(M.pickBest('שמנת לבישול', 1, cands).best.code).toBe('c');
    expect(M.pickBest('שמנת לבישול', 1, cands.slice(0, 2)).best).toBeNull();
  });
  it('cottage 5%: the 9% product is rejected', () => {
    const cands = [
      { code: '9', name: "קוטג' 9% שומן", price: 6.1 },
      { code: '5', name: "קוטג' 5% שומן", price: 6.1 }
    ];
    expect(M.pickBest('קוטג׳ 5%', 1, cands).best.code).toBe('5');
  });
  it('equal matches → cheapest including the N-for-X promo', () => {
    const cands = [
      { code: 'x', name: 'פסטה פנה', price: 5.9, promo: { qty: 5, price: 20 } },
      { code: 'y', name: 'פסטה פנה', price: 4.9 }
    ];
    expect(M.pickBest('פסטה פנה', 5, cands).best.code).toBe('x'); // 20 < 24.5
    expect(M.pickBest('פסטה פנה', 1, cands).best.code).toBe('y');
  });
  it('out-of-stock and zero-price products are never picked', () => {
    const r = M.pickBest('חלב 3%', 1, [{ code: 'o', name: 'חלב 3%', price: 7, out: true }, { code: 'z', name: 'חלב 3%', price: 0 }]);
    expect(r.best).toBeNull();
  });
  it('promo text + empty input edge cases', () => {
    expect(M.parsePromo("מבצע 2 יח' ב- 22 ₪")).toEqual({ qty: 2, price: 22 });
    expect(M.parsePromo(null)).toBeNull();
    expect(M.score('', 'x')).toBe(0);
    expect(M.pickBest('x', 0, null)).toEqual({ best: null, options: [] });
  });
  it('parses Shufersal result tiles, deduped, with purchasable + out-of-stock flags', () => {
    const html = `
      <li class="tileBlock" data-product-code="P_1" data-product-name="חלב 3% בבקבוק" data-product-price="7.35" data-product-purchasable="true" data-selling-method="BY_UNIT">מבצע 2 יח' ב- 13 ₪</li>
      <li class="tileBlock" data-product-code="P_1" data-product-name="חלב 3% בבקבוק" data-product-price="7.35"></li>
      <li class="tileBlock miglog-prod-outOfStock" data-product-code="P_2" data-product-name="חלב 3% קרטון" data-product-price="x"></li>`;
    const doc = new JSDOM(html).window.document;
    expect(M.parseSearch(doc)).toEqual([
      { code: 'P_1', name: 'חלב 3% בבקבוק', price: 7.35, method: 'BY_UNIT', purchasable: true, promo: { qty: 2, price: 13 }, out: false },
      { code: 'P_2', name: 'חלב 3% קרטון', price: 0, method: 'BY_UNIT', purchasable: false, promo: null, out: true }
    ]);
  });
});

describe('/api/match (AI picker for the extension)', () => {
  const items = [{ name: 'שמנת לבישול', candidates: [{ code: 'a', name: 'שמן קנולה', price: 38.9 }, { code: 'c', name: 'שמנת לבישול 15%', price: 5.9 }] }];
  it('validates input', () => {
    expect(validateMatch({}).error).toBe('invalid_items');
    expect(validateMatch({ items: [{ name: '', candidates: [] }] }).error).toBe('invalid_items');
    expect(validateMatch({ items: [{ name: 'x', candidates: [{ code: 1 }] }] })).toEqual({ items: [] });
  });
  it('AI picks are filtered to codes from that item\'s own results', async () => {
    const ai = { text: async () => ({ picks: [{ name: 'שמנת לבישול', code: 'c' }, { name: 'שמנת לבישול', code: 'invented' }, { name: 'other', code: 'c' }, { name: 'שמנת לבישול', code: null }] }) };
    const res = await createMatchHandler(storePicker(ai))(post({ items }));
    expect(await res.json()).toEqual({ picks: [{ name: 'שמנת לבישול', code: 'c' }], source: 'ai' });
  });
  it('no AI / AI down / bad requests', async () => {
    expect(await (await createMatchHandler(null)(post({ items }))).json()).toEqual({ picks: [], source: 'none' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = createMatchHandler(async () => { throw new Error('x'); });
    expect((await (await down(post({ items }))).json()).source).toBe('unavailable');
    expect((await createMatchHandler(null)(post('{bad'))).status).toBe(400);
    expect((await createMatchHandler(null)(post({ items: [] }))).status).toBe(422);
    expect((await createMatchHandler(null)(new Request('http://x', { method: 'GET' }))).status).toBe(405);
  });
});

describe('multi-store promo formats', () => {
  it('reads Tiv Taam / Victory "N ב-₪X" as well as Shufersal "N יח\' ב- X ₪"', () => {
    expect(M.parsePromo('2 ב-₪18.90')).toEqual({ qty: 2, price: 18.9 });
    expect(M.parsePromo('3 ב-₪20')).toEqual({ qty: 3, price: 20 });
    expect(M.parsePromo('במבצע! ₪13.90')).toBeNull();
  });
});
