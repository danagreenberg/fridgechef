// FridgeChef — pure business logic (no DOM, no network). Used by app.js and covered by tests/logic.test.js.

export const HABIT_RATIO = 0.8;

/** Normalize a product name: trim and collapse whitespace. */
export function norm(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ');
}

/** Loose normalization for matching Hebrew product variants (geresh, quotes, extra words). */
function looseNorm(name) {
  return norm(name).toLowerCase().replace(/[׳'״",.\-()]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Find how many units of `targetName` exist in `current`.
 * Checks exact key first, then falls back to token-subset matching so
 * "חלב תנובה 3%" or "חלב" matches baseline "חלב 3%", without confusing
 * distinct products like "גבינה צהובה" vs "גבינה לבנה".
 */
export function findCurrentQty(current, targetName) {
  const t = looseNorm(targetName);
  if (!t) return 0;
  if (current[targetName] != null) return current[targetName];
  const tWords = t.split(' ');
  let total = 0;
  for (const [k, qty] of Object.entries(current)) {
    const c = looseNorm(k);
    if (!c) continue;
    if (c === t) { total += qty; continue; }
    const cWords = c.split(' ');
    const [shorter, longer] = tWords.length <= cWords.length ? [tWords, cWords] : [cWords, tWords];
    if (shorter.every((w) => longer.includes(w))) total += qty;
  }
  return total;
}

/**
 * Full vs. Empty diff: for each baseline item, if Q_curr < Q_base,
 * the difference (Q_base - Q_curr) goes to the shopping list.
 */
export function missingItems(baseline, current) {
  const out = [];
  for (const b of baseline) {
    const cur = findCurrentQty(current, b.name);
    if (cur < b.qty) out.push({ name: b.name, qty: b.qty - cur, cat: b.cat });
  }
  return out;
}

/** Find a list item by normalized name. */
export function findItem(list, name) {
  const key = norm(name);
  return list.find((i) => i.key === key);
}

/**
 * Add to the list, merging by normalized name.
 * The merged line keeps the larger quantity and records every source.
 * Returns the list (mutated in place).
 */
export function addItem(list, name, qty, source) {
  const key = norm(name);
  if (!key) return list;
  const q = Number(qty) > 0 ? Number(qty) : 1;
  const it = findItem(list, key);
  if (it) {
    it.qty = Math.max(it.qty, q);
    if (!it.sources.includes(source)) it.sources.push(source);
  } else {
    list.push({ key, name: key, qty: q, sources: [source] });
  }
  return list;
}

/** Remove an item ("יש לי בבית"). Returns the removed item or null. */
export function removeItem(list, name) {
  const key = norm(name);
  const idx = list.findIndex((i) => i.key === key);
  return idx < 0 ? null : list.splice(idx, 1)[0];
}

/**
 * Habit rule: suggest an item ordered at least twice whose time since the
 * last order reached at least `ratio` of its average interval, and that is
 * not already on the list.
 */
export function habitSuggestions(history, list, ratio = HABIT_RATIO) {
  return history.filter(
    (h) => h.times >= 2 && h.avgDays > 0 && h.daysSince >= ratio * h.avgDays && !findItem(list, h.name)
  );
}

/** Which recipe ingredients are already in the fridge. */
export function recipeStatus(recipe, fridge) {
  return recipe.ing.map((name) => ({ name, have: findCurrentQty(fridge, name) > 0 }));
}

/** Only the ingredients that are missing from the fridge. */
export function missingIngredients(recipe, fridge) {
  return recipeStatus(recipe, fridge).filter((i) => !i.have).map((i) => i.name);
}

/** Cost of `qty` units of a candidate, applying a "N for X" promo when it fits. */
export function lineCost(candidate, qty) {
  const { p, promo } = candidate;
  if (promo && qty >= promo.qty) {
    const packs = Math.floor(qty / promo.qty);
    return packs * promo.price + (qty - packs * promo.qty) * p;
  }
  return qty * p;
}

/**
 * Best-Value Deal Scoring: among in-stock candidates pick the cheapest
 * effective cost. The first catalog candidate is the preferred product —
 * if it is out of stock the result is flagged as a substitution.
 */
export function bestDeal(item, catalog) {
  const cands = catalog[item.key] || [{ t: item.name + ' (מוצר דמו)', p: 9.9 }];
  const inStock = cands.filter((c) => !c.out);
  if (!inStock.length) return { item, none: true };
  const best = inStock.slice().sort((a, b) => lineCost(a, item.qty) - lineCost(b, item.qty))[0];
  const cost = lineCost(best, item.qty);
  const regular = best.p * item.qty;
  const promo = cost < regular - 0.001 ? `${best.promo.qty} ב־₪${best.promo.price}` : null;
  return { item, product: best.t, cost, savings: regular - cost, promo, sub: !!cands[0].out, approved: false };
}

/** Sum of the savings in a built cart. */
export function totalSavings(rows) {
  return rows.reduce((sum, r) => sum + (r.savings || 0), 0);
}

/** Fallback when the store blocks the agent: group the list by category for quick copying. */
export function groupByCategory(list, baseline, fallback = 'כללי') {
  const groups = {};
  for (const item of list) {
    const b = baseline.find((x) => x.name === item.key);
    const cat = b ? b.cat : fallback;
    (groups[cat] = groups[cat] || []).push(item);
  }
  return groups;
}

/** Plain-text version of the list (for the copy fallback). */
export function listToText(list) {
  return list.map((i) => i.name + (i.qty > 1 ? ' ×' + i.qty : '')).join('\n');
}

/** Image-quality gate: low confidence or too few items means "retake". */
export function isLowQuality(scan, minConfidence = 0.65, minItems = 2) {
  return scan.confidence < minConfidence || scan.items < minItems;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Build the habit history from saved orders (data only — no photos).
 * orders: [{ createdAt: ISO string | Date, items: [{ name }] }]
 * Returns [{ name, times, avgDays, daysSince }] — the shape habitSuggestions() expects.
 */
export function historyFromOrders(orders, now = new Date()) {
  const byName = new Map();
  for (const o of orders) {
    const t = new Date(o.createdAt).getTime();
    if (Number.isNaN(t)) continue;
    const seen = new Set();
    for (const it of o.items || []) {
      const key = norm(it.name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(t);
    }
  }
  const nowMs = new Date(now).getTime();
  return [...byName.entries()].map(([name, times]) => {
    times.sort((a, b) => a - b);
    const gaps = times.slice(1).map((t, i) => (t - times[i]) / DAY_MS);
    const avgDays = gaps.length ? Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length) : 0;
    const daysSince = Math.floor((nowMs - times[times.length - 1]) / DAY_MS);
    return { name, times: times.length, avgDays, daysSince };
  });
}
