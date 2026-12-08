// Pure request handling for /api/auth/* (register, login, logout, me, invite, join, members)
// plus resolveHousehold() for enforcing Bearer session tokens on household data endpoints.
// Uses Node built-in scrypt + timingSafeEqual (zero external dependencies).
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { HOUSEHOLD_RE, bad } from './list-api.mjs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_RE = /^[A-Z0-9]{6,12}$/;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [salt, expectedHex] = parts;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function generateInviteCode(length = 6) {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

export function validateRegister(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid_body' };
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
  if (name.length < 2 || name.length > 60) return { error: 'invalid_name' };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 120 || !EMAIL_RE.test(email)) return { error: 'invalid_email' };
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6 || password.length > 128) return { error: 'invalid_password' };
  return { name, email, password };
}

export function validateLogin(body) {
  if (!body || typeof body !== 'object') return { error: 'invalid_body' };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !EMAIL_RE.test(email)) return { error: 'invalid_email' };
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) return { error: 'invalid_password' };
  return { email, password };
}

export function extractToken(req) {
  const header = req.headers.get('authorization') || '';
  const match = /^Bearer\s+([a-f0-9]{32,128})$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Resolve the authorized householdId for data endpoints (/api/list, /api/baseline, /api/orders).
 * - If an Authorization header is sent, the Bearer token MUST be valid and non-expired,
 *   and its session user's householdId is authoritative (prevents X-Household-Id spoofing).
 * - If no Authorization header is sent (guest mode), X-Household-Id is accepted ONLY if
 *   no registered account owns that household (otherwise 401 auth_required).
 */
export async function resolveHousehold(req, authStore = null, now = () => new Date()) {
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (authHeader && authStore) {
    const token = extractToken(req);
    if (!token) return { response: bad('invalid_token', 401) };
    const session = await authStore.findSession(token);
    if (!session || new Date(session.expiresAt).getTime() <= now().getTime()) {
      return { response: bad('invalid_session', 401) };
    }
    return { householdId: session.user.householdId, user: session.user };
  }

  const householdId = req.headers.get('x-household-id') || '';
  if (!HOUSEHOLD_RE.test(householdId)) return { response: bad('missing_or_invalid_household', 401) };
  if (authStore && typeof authStore.householdHasUsers === 'function') {
    const owned = await authStore.householdHasUsers(householdId);
    if (owned) return { response: bad('auth_required', 401) };
  }
  return { householdId, user: null };
}

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  householdId: u.householdId
});

async function requireSession(req, store, now) {
  const token = extractToken(req);
  if (!token) return { response: bad('missing_token', 401) };
  const session = await store.findSession(token);
  if (!session || new Date(session.expiresAt).getTime() <= now().getTime()) {
    return { response: bad('invalid_session', 401) };
  }
  return { token, session };
}

export function createAuthHandler(store, now = () => new Date()) {
  return async (req) => {
    const pathname = new URL(req.url).pathname.replace(/\/+$/, '');
    const action = pathname.slice(pathname.lastIndexOf('/') + 1);

    try {
      if (action === 'register') {
        if (req.method !== 'POST') return bad('method_not_allowed', 405);
        let body;
        try { body = await req.json(); } catch { return bad('invalid_json'); }
        const v = validateRegister(body);
        if (v.error) return bad(v.error, 422);

        const existing = await store.findUserByEmail(v.email);
        if (existing) return bad('email_taken', 409);

        const incomingHh = req.headers.get('x-household-id') || '';
        const householdId = HOUSEHOLD_RE.test(incomingHh) ? incomingHh : `hh-${randomUUID()}`;
        const user = {
          id: `usr-${randomUUID()}`,
          name: v.name,
          email: v.email,
          passwordHash: hashPassword(v.password),
          householdId
        };
        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
        await store.createUserWithSession(user, token, expiresAt);
        return Response.json({ token, user: publicUser(user) }, { status: 201 });
      }

      if (action === 'login') {
        if (req.method !== 'POST') return bad('method_not_allowed', 405);
        let body;
        try { body = await req.json(); } catch { return bad('invalid_json'); }
        const v = validateLogin(body);
        if (v.error) return bad(v.error, 422);

        const user = await store.findUserByEmail(v.email);
        if (!user || !verifyPassword(v.password, user.passwordHash)) {
          return bad('invalid_credentials', 401);
        }
        const token = randomBytes(32).toString('hex');
        const expiresAt = new Date(now().getTime() + SESSION_TTL_MS);
        await store.createSession(user.id, token, expiresAt);
        return Response.json({ token, user: publicUser(user) });
      }

      if (action === 'me') {
        if (req.method !== 'GET') return bad('method_not_allowed', 405);
        const auth = await requireSession(req, store, now);
        if (auth.response) return auth.response;
        return Response.json({ user: publicUser(auth.session.user) });
      }

      if (action === 'logout') {
        if (req.method !== 'POST') return bad('method_not_allowed', 405);
        const token = extractToken(req);
        if (!token) return bad('missing_token', 401);
        await store.deleteSession(token);
        return Response.json({ ok: true });
      }

      if (action === 'invite') {
        if (req.method !== 'POST') return bad('method_not_allowed', 405);
        const auth = await requireSession(req, store, now);
        if (auth.response) return auth.response;
        const code = generateInviteCode();
        const expiresAt = new Date(now().getTime() + INVITE_TTL_MS);
        await store.createInvite({
          code,
          householdId: auth.session.user.householdId,
          createdBy: auth.session.user.id,
          expiresAt
        });
        return Response.json({ code, expiresAt: expiresAt.toISOString() }, { status: 201 });
      }

      if (action === 'join') {
        if (req.method !== 'POST') return bad('method_not_allowed', 405);
        const auth = await requireSession(req, store, now);
        if (auth.response) return auth.response;
        let body;
        try { body = await req.json(); } catch { return bad('invalid_json'); }
        const code = typeof body?.code === 'string' ? body.code.trim().toUpperCase().replace(/[\s-]+/g, '') : '';
        if (!INVITE_CODE_RE.test(code)) return bad('invalid_invite_code', 422);

        const invite = await store.findInvite(code);
        if (!invite || new Date(invite.expiresAt).getTime() <= now().getTime()) {
          return bad('invite_not_found_or_expired', 404);
        }
        await store.updateUserHousehold(auth.session.user.id, invite.householdId);
        const updated = { ...auth.session.user, householdId: invite.householdId };
        return Response.json({ user: publicUser(updated) });
      }

      if (action === 'members') {
        if (req.method !== 'GET') return bad('method_not_allowed', 405);
        const auth = await requireSession(req, store, now);
        if (auth.response) return auth.response;
        const members = await store.listHouseholdMembers(auth.session.user.householdId);
        return Response.json({ members });
      }

      return bad('not_found', 404);
    } catch (e) {
      console.error('auth api error', e);
      return bad('storage_unavailable', 503);
    }
  };
}
