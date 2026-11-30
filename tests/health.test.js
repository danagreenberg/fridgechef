import { describe, it, expect } from 'vitest';
import handler, { config, VERSION } from '../netlify/functions/health.mjs';

describe('GET /api/health', () => {
  it('is mounted under /api', () => {
    expect(config.path).toBe('/api/health');
  });

  it('returns ok + version as JSON', async () => {
    const res = await handler(new Request('http://x/api/health'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, service: 'fridgechef-api', version: VERSION });
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });

  it('rejects non-GET with 405', async () => {
    const res = await handler(new Request('http://x/api/health', { method: 'POST' }));
    expect(res.status).toBe(405);
  });
});
