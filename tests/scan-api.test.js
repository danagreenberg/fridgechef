import { describe, it, expect, vi } from 'vitest';
import {
  createScanHandler,
  validateScanRequest,
  normalizeDetectedItems,
  DEMO_BASELINE,
  DEMO_FRIDGE,
  MAX_IMAGE_CHARS
} from '../netlify/functions/lib/scan-api.mjs';

const HH = 'hh-12345678';
const req = (method, body, hh = HH) =>
  new Request('http://x/api/scan', {
    method,
    headers: hh ? { 'x-household-id': hh, 'content-type': 'application/json' } : {},
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('validateScanRequest', () => {
  it('accepts valid baseline/fridge requests with or without image', () => {
    expect(validateScanRequest({ mode: 'baseline' })).toEqual({
      mode: 'baseline',
      imageBase64: null,
      mimeType: null,
      baselineNames: []
    });
    expect(validateScanRequest({
      mode: 'fridge',
      imageBase64: 'YWJj',
      mimeType: 'image/jpeg',
      baselineNames: ['  חלב 3% ', '', 'x'.repeat(81)]
    })).toEqual({
      mode: 'fridge',
      imageBase64: 'YWJj',
      mimeType: 'image/jpeg',
      baselineNames: ['חלב 3%']
    });
  });

  it('rejects invalid shapes, modes, images, mime types, and baselineNames', () => {
    expect(validateScanRequest(null).error).toBe('invalid_body');
    expect(validateScanRequest({ mode: 'other' }).error).toBe('invalid_mode');
    expect(validateScanRequest({ mode: 'fridge', imageBase64: 123, mimeType: 'image/png' }).error).toBe('invalid_image');
    expect(validateScanRequest({ mode: 'fridge', imageBase64: 'a'.repeat(MAX_IMAGE_CHARS + 1), mimeType: 'image/png' }).error).toBe('invalid_image');
    expect(validateScanRequest({ mode: 'fridge', imageBase64: 'YWJj', mimeType: 'application/pdf' }).error).toBe('invalid_mime_type');
    expect(validateScanRequest({ mode: 'fridge', baselineNames: 'not-an-array' }).error).toBe('invalid_baseline_names');
  });
});

describe('normalizeDetectedItems', () => {
  it('handles non-arrays, clamps quantities, skips invalid names, and merges duplicates', () => {
    expect(normalizeDetectedItems(null)).toEqual([]);
    expect(normalizeDetectedItems([
      { name: '', qty: 2 },
      { name: 'x'.repeat(81), qty: 1 },
      { name: '  חלב 3% ', qty: 0 },
      { name: 'חלב 3%', cat: 'חלב וביצים', qty: 150 },
      { name: 'חלב 3%', cat: 'אחר', qty: 2 }
    ])).toEqual([{ name: 'חלב 3%', cat: 'חלב וביצים', qty: 99 }]);
  });
});

describe('/api/scan handler', () => {
  it('enforces auth (401), method (405), JSON (400), and validation (422)', async () => {
    const h = createScanHandler();
    expect((await h(req('POST', { mode: 'fridge' }, null))).status).toBe(401);
    expect((await h(req('GET'))).status).toBe(405);
    expect((await h(req('POST', '{bad'))).status).toBe(400);
    expect((await h(req('POST', { mode: 'bad' }))).status).toBe(422);
  });

  it('falls back to deterministic demo detection when no provider or image is given', async () => {
    const h = createScanHandler();
    const base = await (await h(req('POST', { mode: 'baseline' }))).json();
    expect(base.source).toBe('demo');
    expect(base.lowQuality).toBe(false);
    expect(base.items).toEqual(DEMO_BASELINE);

    const fridge = await (await h(req('POST', { mode: 'fridge' }))).json();
    expect(fridge.source).toBe('demo');
    expect(fridge.items).toEqual(DEMO_FRIDGE);
  });

  it('calls vision provider when image is provided and applies the low-quality gate', async () => {
    const goodProvider = vi.fn(async () => ({
      confidence: 0.88,
      items: [
        { name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 },
        { name: 'מלפפונים', cat: 'ירקות ופירות', qty: 4 }
      ]
    }));
    const h = createScanHandler(goodProvider);
    const res = await h(req('POST', { mode: 'fridge', imageBase64: 'YWJj', mimeType: 'image/webp' }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({
      mode: 'fridge',
      items: [
        { name: 'חלב 3%', cat: 'חלב וביצים', qty: 2 },
        { name: 'מלפפונים', cat: 'ירקות ופירות', qty: 4 }
      ],
      confidence: 0.88,
      lowQuality: false,
      source: 'vision'
    });

    const darkHandler = createScanHandler(async () => ({ confidence: 0.4, items: [{ name: 'חלב', qty: 1 }] }));
    const dark = await (await darkHandler(req('POST', { mode: 'fridge', imageBase64: 'YWJj', mimeType: 'image/jpeg' }))).json();
    expect(dark.lowQuality).toBe(true);

    const nanConfHandler = createScanHandler(async () => ({ confidence: 'bad', items: [] }));
    const nanData = await (await nanConfHandler(req('POST', { mode: 'fridge', imageBase64: 'YWJj', mimeType: 'image/jpeg' }))).json();
    expect(nanData.confidence).toBe(0);
    expect(nanData.lowQuality).toBe(true);
  });

  it('returns 503 when vision provider throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = createScanHandler(async () => { throw new Error('upstream down'); });
    const res = await h(req('POST', { mode: 'fridge', imageBase64: 'YWJj', mimeType: 'image/png' }));
    expect(res.status).toBe(503);
  });
});
