// Stage 1 — first Netlify Function. All backend access (DB, Blobs, AI) will go
// through functions under /api/*; the browser never talks to the backend directly.
export const VERSION = '0.1.0';

export default async (req) => {
  if (req.method !== 'GET') {
    return Response.json({ error: 'method_not_allowed' }, { status: 405 });
  }
  return Response.json({
    ok: true,
    service: 'fridgechef-api',
    version: VERSION,
    time: new Date().toISOString()
  });
};

export const config = { path: '/api/health' };
