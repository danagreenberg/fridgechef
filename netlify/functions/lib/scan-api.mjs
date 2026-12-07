// Pure request handling for /api/scan (Stage 4 — AI Vision fridge scan).
// PRD Iron Rule 4: photos are processed in memory only and NEVER persisted or logged.
// Vision provider is injected so the handler is 100% unit-testable without network calls.
import { norm, isLowQuality } from '../../../site/logic.js';
import { HOUSEHOLD_RE, bad } from './list-api.mjs';

export const MODES = ['baseline', 'fridge'];
export const MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMAGE_CHARS = 5_500_000;
const DEFAULT_CAT = 'כללי';

export const DEMO_BASELINE = [
  { name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 },
  { name: 'ביצים L', cat: 'חלב וביצים', qty: 1 },
  { name: "קוטג' 5%", cat: 'חלב וביצים', qty: 1 },
  { name: 'גבינה צהובה', cat: 'חלב וביצים', qty: 1 },
  { name: 'פרמזן', cat: 'חלב וביצים', qty: 1 },
  { name: 'חמאה', cat: 'חלב וביצים', qty: 1 },
  { name: 'יוגורט', cat: 'חלב וביצים', qty: 4 },
  { name: 'עגבניות שרי', cat: 'ירקות ופירות', qty: 1 },
  { name: 'מלפפונים', cat: 'ירקות ופירות', qty: 6 },
  { name: 'גזר', cat: 'ירקות ופירות', qty: 1 },
  { name: 'תפוזים', cat: 'ירקות ופירות', qty: 6 },
  { name: 'לימון', cat: 'ירקות ופירות', qty: 2 },
  { name: 'מים מוגזים', cat: 'משקאות', qty: 3 }
];

export const DEMO_FRIDGE = [
  { name: "קוטג' 5%", cat: 'חלב וביצים', qty: 1 },
  { name: 'פרמזן', cat: 'חלב וביצים', qty: 1 },
  { name: 'חמאה', cat: 'חלב וביצים', qty: 1 },
  { name: 'מלפפונים', cat: 'ירקות ופירות', qty: 2 },
  { name: 'לימון', cat: 'ירקות ופירות', qty: 1 },
  { name: 'מים מוגזים', cat: 'משקאות', qty: 1 }
];

export function validateScanRequest(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid_body' };
  if (!MODES.includes(body.mode)) return { error: 'invalid_mode' };

  let imageBase64 = null;
  let mimeType = null;
  if (body.imageBase64 !== undefined && body.imageBase64 !== null && body.imageBase64 !== '') {
    if (typeof body.imageBase64 !== 'string' || body.imageBase64.length > MAX_IMAGE_CHARS) {
      return { error: 'invalid_image' };
    }
    if (!MIME_TYPES.includes(body.mimeType)) return { error: 'invalid_mime_type' };
    imageBase64 = body.imageBase64;
    mimeType = body.mimeType;
  }

  let baselineNames = [];
  if (body.baselineNames !== undefined) {
    if (!Array.isArray(body.baselineNames)) return { error: 'invalid_baseline_names' };
    baselineNames = body.baselineNames
      .map((n) => norm(n))
      .filter((n) => n.length > 0 && n.length <= 80)
      .slice(0, 200);
  }

  return { mode: body.mode, imageBase64, mimeType, baselineNames };
}

export function normalizeDetectedItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const seen = new Map();
  for (const raw of rawItems) {
    const name = norm(raw && raw.name);
    if (!name || name.length > 80) continue;
    const n = Math.round(Number(raw.qty));
    const qty = Number.isFinite(n) && n >= 1 ? Math.min(n, 99) : 1;
    const cat = norm(raw && raw.cat).slice(0, 40) || DEFAULT_CAT;
    const prev = seen.get(name);
    if (prev) {
      prev.qty = Math.max(prev.qty, qty);
      if (prev.cat === DEFAULT_CAT && cat !== DEFAULT_CAT) prev.cat = cat;
    } else {
      seen.set(name, { name, cat, qty });
    }
  }
  return [...seen.values()];
}

export function createScanHandler(visionProvider = null) {
  return async (req) => {
    const householdId = req.headers.get('x-household-id') || '';
    if (!HOUSEHOLD_RE.test(householdId)) return bad('missing_or_invalid_household', 401);
    if (req.method !== 'POST') return bad('method_not_allowed', 405);

    let body;
    try { body = await req.json(); } catch { return bad('invalid_json'); }
    const v = validateScanRequest(body);
    if (v.error) return bad(v.error, 422);

    if (v.imageBase64 && visionProvider) {
      try {
        const res = await visionProvider(v);
        const items = normalizeDetectedItems(res && res.items);
        const rawConf = Number(res && res.confidence);
        const confidence = Number.isFinite(rawConf) ? Math.max(0, Math.min(1, rawConf)) : 0;
        const lowQuality = isLowQuality({ confidence, items: items.length });
        return Response.json({ mode: v.mode, items, confidence, lowQuality, source: 'vision' });
      } catch (e) {
        console.error('scan vision error', e);
        return bad('vision_unavailable', 503);
      }
    }

    const items = v.mode === 'baseline' ? DEMO_BASELINE : DEMO_FRIDGE;
    return Response.json({
      mode: v.mode,
      items: items.map((i) => ({ ...i })),
      confidence: 0.91,
      lowQuality: false,
      source: 'demo'
    });
  };
}
