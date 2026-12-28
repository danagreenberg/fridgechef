import { describe, it, expect } from 'vitest';
import {
  norm, findCurrentQty, missingItems, findItem, addItem, removeItem, habitSuggestions,
  recipeStatus, missingIngredients, lineCost, bestDeal, totalSavings,
  groupByCategory, listToText, isLowQuality, HABIT_RATIO
} from '../site/logic.js';

const baseline = [
  { name: 'חלב', cat: 'חלב וביצים', qty: 2 },
  { name: 'ביצים', cat: 'חלב וביצים', qty: 1 },
  { name: "קוטג'", cat: 'חלב וביצים', qty: 1 }
];

describe('norm', () => {
  it('trims and collapses spaces', () => expect(norm('  חלב   3% ')).toBe('חלב 3%'));
  it('handles empty values', () => {
    expect(norm(undefined)).toBe('');
    expect(norm(null)).toBe('');
  });
});

describe('missingItems — full vs. empty diff', () => {
  it('TC-01: returns only what is missing, without duplicates', () => {
    const res = missingItems(baseline, { "קוטג'": 1 });
    expect(res.map((r) => r.name)).toEqual(['חלב', 'ביצים']);
  });
  it('adds only the difference Q_base - Q_curr', () => {
    expect(missingItems(baseline, { 'חלב': 1, 'ביצים': 1, "קוטג'": 1 })).toEqual([{ name: 'חלב', qty: 1, cat: 'חלב וביצים' }]);
  });
  it('returns nothing when the fridge is full', () => {
    expect(missingItems(baseline, { 'חלב': 2, 'ביצים': 3, "קוטג'": 1 })).toEqual([]);
  });
  it('treats an empty fridge as missing everything', () => {
    expect(missingItems(baseline, {})).toHaveLength(3);
  });
  it('matches general/brand/punctuation variants without marking existing items as missing', () => {
    const base = [
      { name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 },
      { name: "קוטג' 5%", cat: 'חלב וביצים', qty: 1 },
      { name: 'גבינה צהובה', cat: 'חלב וביצים', qty: 1 }
    ];
    const cur = { 'חלב תנובה 3%': 1, 'קוטג׳ 5%': 1, 'גבינה לבנה': 1, '': 5 };
    expect(missingItems(base, cur)).toEqual([
      { name: 'חלב 3%', qty: 1, cat: 'חלב וביצים' },
      { name: 'גבינה צהובה', qty: 1, cat: 'חלב וביצים' }
    ]);
    expect(findCurrentQty({ 'חלב': 2 }, 'חלב 3%')).toBe(2);
    expect(findCurrentQty(cur, '')).toBe(0);
  });
});

describe('addItem / findItem / removeItem — merged list', () => {
  it('merges by normalized name and keeps every source', () => {
    const list = [];
    addItem(list, 'חלב', 2, 'מקרר');
    addItem(list, ' חלב ', 1, 'מתכון');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ qty: 2, sources: ['מקרר', 'מתכון'] });
  });
  it('does not repeat the same source', () => {
    const list = [];
    addItem(list, 'קפה', 1, 'ידני');
    addItem(list, 'קפה', 3, 'ידני');
    expect(list[0]).toMatchObject({ qty: 3, sources: ['ידני'] });
  });
  it('ignores empty names and fixes bad quantities', () => {
    const list = [];
    addItem(list, '   ', 1, 'ידני');
    addItem(list, 'פסטה', 0, 'ידני');
    expect(list).toEqual([{ key: 'פסטה', name: 'פסטה', qty: 1, sources: ['ידני'] }]);
  });
  it('finds and removes an item ("יש לי בבית")', () => {
    const list = [];
    addItem(list, 'לחם', 1, 'ידני');
    expect(findItem(list, 'לחם')).toBeTruthy();
    expect(removeItem(list, 'לחם').name).toBe('לחם');
    expect(list).toHaveLength(0);
    expect(removeItem(list, 'לחם')).toBeNull();
  });
});

describe('habitSuggestions — learning from manual adds', () => {
  const history = [
    { name: 'נייר סופג', times: 3, avgDays: 14, daysSince: 15 },
    { name: 'פסטה', times: 2, avgDays: 14, daysSince: 11 },
    { name: 'קפה', times: 1, avgDays: 0, daysSince: 30 }
  ];
  it('TC-02: suggests an item bought 3 times every 14 days after 15 days', () => {
    expect(habitSuggestions(history, []).map((h) => h.name)).toEqual(['נייר סופג']);
  });
  it('uses the 80% threshold', () => {
    expect(HABIT_RATIO).toBe(0.8);
    const atThreshold = [{ name: 'פסטה', times: 2, avgDays: 10, daysSince: 8 }];
    expect(habitSuggestions(atThreshold, [])).toHaveLength(1);
  });
  it('never suggests something bought only once', () => {
    expect(habitSuggestions(history, [], 0).map((h) => h.name)).not.toContain('קפה');
  });
  it('skips items already on the list', () => {
    const list = addItem([], 'נייר סופג', 1, 'ידני');
    expect(habitSuggestions(history, list)).toHaveLength(0);
  });
});

describe('recipes — add only missing ingredients', () => {
  const recipe = { ing: ['חמאה', 'שמנת', 'פטריות'] };
  it('TC-03: butter is in the fridge, so only cream and mushrooms are added', () => {
    expect(missingIngredients(recipe, { 'חמאה': 1 })).toEqual(['שמנת', 'פטריות']);
    expect(recipeStatus(recipe, { 'חמאה': 1 })[0]).toEqual({ name: 'חמאה', have: true });
  });
  it('treats zero quantity as missing', () => {
    expect(missingIngredients(recipe, { 'חמאה': 0 })).toHaveLength(3);
  });
});

describe('lineCost / bestDeal — best-value cart', () => {
  const catalog = {
    'שמנת': [{ t: 'שמנת 250', p: 11, promo: { qty: 2, price: 18 } }],
    'גבינה': [{ t: 'מועדפת', p: 15.9, out: true }, { t: 'חלופה', p: 14.5 }],
    'חלב': [{ t: 'יקר', p: 7 }, { t: 'זול', p: 6 }],
    'אזל': [{ t: 'אין', p: 5, out: true }]
  };
  it('TC-04: picks the "2 for ₪18" deal and reports ₪4 savings', () => {
    const d = bestDeal({ key: 'שמנת', name: 'שמנת', qty: 2 }, catalog);
    expect(d.cost).toBe(18);
    expect(d.savings).toBe(4);
    expect(d.promo).toBe('2 ב־₪18');
  });
  it('applies the promo only on full packs', () => {
    expect(lineCost(catalog['שמנת'][0], 3)).toBe(29);
    expect(lineCost(catalog['שמנת'][0], 1)).toBe(11);
  });
  it('chooses the cheapest in-stock option', () => {
    expect(bestDeal({ key: 'חלב', name: 'חלב', qty: 1 }, catalog).product).toBe('זול');
  });
  it('flags a substitution when the preferred product is out of stock', () => {
    const d = bestDeal({ key: 'גבינה', name: 'גבינה', qty: 1 }, catalog);
    expect(d).toMatchObject({ product: 'חלופה', sub: true, approved: false, promo: null });
  });
  it('returns "none" when nothing is in stock', () => {
    expect(bestDeal({ key: 'אזל', name: 'אזל', qty: 1 }, catalog).none).toBe(true);
  });
  it('uses a demo product for unknown items', () => {
    expect(bestDeal({ key: 'משהו', name: 'משהו', qty: 2 }, catalog).cost).toBeCloseTo(19.8);
  });
  it('sums the savings of a cart', () => {
    expect(totalSavings([{ savings: 4 }, { savings: 0.5 }, { none: true }])).toBeCloseTo(4.5);
  });
});

describe('fallbacks and quality gate', () => {
  it('TC-05: groups the list by aisle when the store blocks the agent', () => {
    const list = [];
    addItem(list, 'חלב', 2, 'מקרר');
    addItem(list, 'קפה', 1, 'ידני');
    const groups = groupByCategory(list, baseline);
    expect(Object.keys(groups)).toEqual(['חלב וביצים', 'כללי']);
    expect(listToText(list)).toBe('חלב ×2\nקפה');
  });
  it('asks for a retake under 0.65 confidence or with fewer than 2 items', () => {
    expect(isLowQuality({ confidence: 0.5, items: 10 })).toBe(true);
    expect(isLowQuality({ confidence: 0.9, items: 1 })).toBe(true);
    expect(isLowQuality({ confidence: 0.9, items: 6 })).toBe(false);
  });
});
