// The two AI agents behind the API (class diagram: FridgeScannerAgent + the deal/matching step
// of SupermarketBotAgent). Both talk to models only through the AIProviderAdapter and validate
// every reply with Zod, so a model can never inject products or prices that don't exist.
import { z } from 'zod';
import { askValidated } from './adapter.mjs';

export const ScanSchema = z.object({
  confidence: z.coerce.number().min(0).max(1),
  items: z.array(z.object({
    name: z.string().min(1).max(80),
    cat: z.string().max(40).optional(),
    qty: z.coerce.number().optional()
  })).max(200)
});

export function scanPrompt({ mode, baselineNames = [] }) {
  return [
    `You are FridgeChef's fridge scanner. Look at this ${mode === 'baseline' ? 'FULL' : 'CURRENT'} refrigerator photo.`,
    'List every grocery product you can actually see. Use short Hebrew product names as an Israeli shopper would write them',
    '(e.g. "חלב 3%", "ביצים L", "עגבניות שרי"), a Hebrew category (e.g. "חלב וביצים", "ירקות ופירות", "משקאות"), and a whole-number quantity.',
    baselineNames.length ? `When an item matches one of these household names, use that exact name: ${baselineNames.join(', ')}.` : '',
    'Never guess products you cannot see. If the photo is dark, blurry or not a fridge, set confidence below 0.5 and return few or no items.',
    'Reply with JSON only: {"confidence": number 0-1, "items": [{"name": string, "cat": string, "qty": integer}]}'
  ].filter(Boolean).join('\n');
}

/** FridgeScannerAgent → a visionProvider for createScanHandler(). */
export function fridgeScanner(ai) {
  return (req) => askValidated(
    () => ai.vision({ prompt: scanPrompt(req), imageBase64: req.imageBase64, mimeType: req.mimeType }),
    ScanSchema
  );
}

export const MatchSchema = z.object({
  matches: z.array(z.object({ name: z.string(), key: z.string().nullable() })).max(200)
});

export function matchPrompt(names, catalogKeys) {
  return [
    "You map a shopper's free-text Hebrew grocery items to products the supermarket actually sells.",
    `Store product list: ${JSON.stringify(catalogKeys)}`,
    `Shopper items: ${JSON.stringify(names)}`,
    'For each shopper item return the single best matching product from the store list (same product, synonyms, spelling or plural variants).',
    'Match only the SAME product (generic name, brand-less, spelling or plural variants, e.g. "עגבניה" → "עגבניות"). A different product or variant (e.g. sweet cream vs cooking cream) → null.',
    'Never invent products that are not in the list.',
    'Reply with JSON only: {"matches": [{"name": shopper item, "key": store product or null}]}'
  ].join('\n');
}

/**
 * Product-matching agent: maps items the store catalog doesn't know to real catalog keys.
 * Returns Map(name → key) containing only keys that exist in the catalog.
 */
export function productMatcher(ai) {
  return async (names, catalogKeys) => {
    const out = await askValidated(() => ai.text({ prompt: matchPrompt(names, catalogKeys) }), MatchSchema);
    const allowed = new Set(catalogKeys);
    const wanted = new Set(names);
    const map = new Map();
    for (const m of out.matches) {
      if (wanted.has(m.name) && m.key && allowed.has(m.key)) map.set(m.name, m.key);
    }
    return map;
  };
}
