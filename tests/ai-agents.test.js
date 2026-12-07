import { describe, it, expect, vi } from 'vitest';
import { createAIAdapter, parseJSON, askValidated, DEFAULT_MODELS } from '../netlify/functions/lib/ai/adapter.mjs';
import { fridgeScanner, productMatcher, scanPrompt, ScanSchema } from '../netlify/functions/lib/ai/agents.mjs';
import { createScanHandler } from '../netlify/functions/lib/scan-api.mjs';
import { createCartHandler } from '../netlify/functions/lib/catalog-api.mjs';

const IMG = { imageBase64: 'aGVsbG8=', mimeType: 'image/jpeg' };
const HH = 'hh-12345678';
const post = (body) => new Request('http://x', { method: 'POST', headers: { 'x-household-id': HH }, body: JSON.stringify(body) });

function fakeGemini(replies) {
  const calls = [];
  return { calls, models: { generateContent: async (args) => { calls.push(args); return { text: replies.shift() }; } } };
}
function fakeAnthropic(replies) {
  const calls = [];
  return { calls, messages: { create: async (args) => { calls.push(args); return { content: [{ type: 'text', text: replies.shift() }, { type: 'tool_use' }] }; } } };
}

describe('parseJSON', () => {
  it('reads JSON inside fences or extra text', () => {
    expect(parseJSON('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJSON('sure! {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
  });
  it('throws when there is no JSON', () => {
    expect(() => parseJSON('no json here')).toThrow('no_json_in_reply');
    expect(() => parseJSON(undefined)).toThrow('no_json_in_reply');
  });
});

describe('createAIAdapter (model-agnostic)', () => {
  it('returns null when the provider has no credentials → demo fallback', async () => {
    expect(await createAIAdapter({})).toBeNull();
    expect(await createAIAdapter({ AI_PROVIDER: 'anthropic' })).toBeNull();
    expect(await createAIAdapter({ AI_PROVIDER: 'ollama' })).toBeNull();
  });
  it('rejects unknown providers', async () => {
    await expect(createAIAdapter({ AI_PROVIDER: 'nope' })).rejects.toThrow('unknown_ai_provider');
  });
  it('builds real SDK clients when gateway credentials exist', async () => {
    const g = await createAIAdapter({ GEMINI_API_KEY: 'k' });
    expect(g.provider).toBe('gemini');
    const a = await createAIAdapter({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'k' });
    expect(a.models).toEqual(DEFAULT_MODELS.anthropic);
  });
  it('gemini: sends image + prompt, honours model overrides', async () => {
    const g = fakeGemini(['{"ok":1}', '{"ok":2}']);
    const ai = await createAIAdapter({ AI_VISION_MODEL: 'm-vision' }, { gemini: g });
    expect(await ai.vision({ prompt: 'p', ...IMG })).toEqual({ ok: 1 });
    expect(g.calls[0].model).toBe('m-vision');
    expect(g.calls[0].contents[0].parts[1].inlineData).toEqual({ mimeType: 'image/jpeg', data: 'aGVsbG8=' });
    expect(await ai.text({ prompt: 'p' })).toEqual({ ok: 2 });
    expect(g.calls[1].model).toBe(DEFAULT_MODELS.gemini.text);
  });
  it('anthropic: image block first, text replies joined', async () => {
    const c = fakeAnthropic(['{"v":1}', '{"t":1}']);
    const ai = await createAIAdapter({ AI_PROVIDER: 'anthropic' }, { anthropic: c });
    expect(await ai.vision({ prompt: 'p', ...IMG })).toEqual({ v: 1 });
    expect(c.calls[0].messages[0].content[0].source.media_type).toBe('image/jpeg');
    expect(await ai.text({ prompt: 'p' })).toEqual({ t: 1 });
  });
  it('ollama: local server via /api/chat with images', async () => {
    const calls = [];
    const fetchImpl = async (url, opts) => { calls.push([url, JSON.parse(opts.body)]); return { ok: true, json: async () => ({ message: { content: '{"x":1}' } }) }; };
    const ai = await createAIAdapter({ AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://localhost:11434/' }, { fetch: fetchImpl });
    expect(await ai.vision({ prompt: 'p', ...IMG })).toEqual({ x: 1 });
    expect(calls[0][0]).toBe('http://localhost:11434/api/chat');
    expect(calls[0][1].messages[0].images).toEqual(['aGVsbG8=']);
    expect(await ai.text({ prompt: 'p' })).toEqual({ x: 1 });
    const bad = await createAIAdapter({ AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://h' }, { fetch: async () => ({ ok: false, status: 500 }) });
    await expect(bad.text({ prompt: 'p' })).rejects.toThrow('ollama_http_500');
  });
});

describe('askValidated (Zod + one retry)', () => {
  it('retries once after an invalid reply, then succeeds', async () => {
    const call = vi.fn().mockResolvedValueOnce({ confidence: 'x' }).mockResolvedValueOnce({ confidence: 0.9, items: [] });
    expect(await askValidated(call, ScanSchema)).toEqual({ confidence: 0.9, items: [] });
    expect(call).toHaveBeenCalledTimes(2);
  });
  it('gives up after two bad replies or errors', async () => {
    await expect(askValidated(async () => ({}), ScanSchema)).rejects.toThrow('ai_invalid_output');
    await expect(askValidated(async () => { throw new Error('net'); }, ScanSchema)).rejects.toThrow('net');
  });
});

describe('FridgeScannerAgent through /api/scan', () => {
  it('prompt includes household names when given', () => {
    expect(scanPrompt({ mode: 'baseline', baselineNames: ['חלב 3%'] })).toContain('חלב 3%');
    expect(scanPrompt({ mode: 'fridge' })).toContain('CURRENT');
  });
  it('real detection: normalized items + quality gate', async () => {
    const ai = { vision: async () => ({ confidence: 0.92, items: [{ name: ' חלב 3% ', cat: 'חלב וביצים', qty: 2 }, { name: 'גזר', qty: 1 }] }) };
    const res = await createScanHandler(fridgeScanner(ai))(post({ mode: 'fridge', ...IMG }));
    const body = await res.json();
    expect(body.source).toBe('vision');
    expect(body.items.map((i) => i.name)).toEqual(['חלב 3%', 'גזר']);
    expect(body.lowQuality).toBe(false);
  });
  it('dark photo → lowQuality (confidence < 0.65)', async () => {
    const ai = { vision: async () => ({ confidence: 0.3, items: [{ name: 'חלב', qty: 1 }] }) };
    const body = await (await createScanHandler(fridgeScanner(ai))(post({ mode: 'fridge', ...IMG }))).json();
    expect(body.lowQuality).toBe(true);
  });
  it('model keeps returning garbage → 503, never invented items', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const ai = { vision: async () => ({ items: 'lots' }) };
    expect((await createScanHandler(fridgeScanner(ai))(post({ mode: 'fridge', ...IMG }))).status).toBe(503);
  });
});

describe('product-matching agent through /api/cart', () => {
  it('maps unknown items to real catalog products only', async () => {
    const ai = { text: async () => ({ matches: [
      { name: 'חלב', key: 'חלב 3%' },
      { name: 'שוקו', key: 'שוקו שלא קיים' },
      { name: 'מישהו אחר', key: 'גזר' },
      { name: 'טחינה', key: null }
    ] }) };
    const res = await createCartHandler(productMatcher(ai))(post({ items: [
      { name: 'חלב', qty: 1 }, { name: 'שוקו', qty: 1 }, { name: 'טחינה', qty: 1 }, { name: 'גזר', qty: 1 }
    ] }));
    const body = await res.json();
    expect(body.aiMatched).toBe(1);
    const milk = body.rows.find((r) => r.item.key === 'חלב');
    expect(milk).toMatchObject({ matched: 'חלב 3%', matchedBy: 'ai', product: 'חלב 3% טרה 1 ל׳', sub: true });
    expect(body.rows.find((r) => r.item.key === 'שוקו').matchedBy).toBeUndefined();
  });
  it('known items never reach the AI; AI failure falls back to the catalog', async () => {
    const text = vi.fn();
    await createCartHandler(productMatcher({ text }))(post({ items: [{ name: 'גזר', qty: 1 }] }));
    expect(text).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { text: async () => { throw new Error('gateway down'); } };
    const res = await createCartHandler(productMatcher(broken))(post({ items: [{ name: 'חלב', qty: 1 }] }));
    expect(res.status).toBe(200);
    expect((await res.json()).aiMatched).toBe(0);
  });
});
