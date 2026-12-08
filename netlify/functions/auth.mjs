// /api/auth/register  POST — create account + session
// /api/auth/login     POST — verify credentials + session
// /api/auth/me        GET  — return current logged-in user
// /api/auth/logout    POST — revoke current session token
// /api/auth/invite    POST — create 7-day household invite code
// /api/auth/join      POST — join an existing household using an invite code
// /api/auth/members   GET  — list members sharing the current household
import { dbAuthStore } from './lib/auth-store.mjs';
import { createAuthHandler } from './lib/auth-api.mjs';

export default createAuthHandler(dbAuthStore);
export const config = { path: '/api/auth/*' };
