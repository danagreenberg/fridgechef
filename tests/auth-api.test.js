import { describe, it, expect, vi } from 'vitest';
import {
  createAuthHandler,
  hashPassword,
  verifyPassword,
  validateRegister,
  validateLogin,
  extractToken,
  generateInviteCode,
  resolveHousehold,
  SESSION_TTL_MS,
  INVITE_TTL_MS
} from '../netlify/functions/lib/auth-api.mjs';
import { createListHandler } from '../netlify/functions/lib/list-api.mjs';
import { createBaselineHandler } from '../netlify/functions/lib/household-api.mjs';

function memoryStore() {
  const usersByEmail = new Map();
  const usersById = new Map();
  const sessions = new Map();
  const invites = new Map();
  return {
    usersByEmail,
    sessions,
    invites,
    findUserByEmail: async (email) => usersByEmail.get(email) || null,
    createUserWithSession: async (user, token, expiresAt) => {
      usersByEmail.set(user.email, user);
      usersById.set(user.id, user);
      sessions.set(token, { expiresAt, user });
    },
    createSession: async (userId, token, expiresAt) => {
      sessions.set(token, { expiresAt, user: usersById.get(userId) });
    },
    findSession: async (token) => {
      const s = sessions.get(token);
      if (!s) return null;
      return { expiresAt: s.expiresAt, user: usersById.get(s.user.id) };
    },
    deleteSession: async (token) => { sessions.delete(token); },
    householdHasUsers: async (hh) => [...usersById.values()].some((u) => u.householdId === hh),
    createInvite: async (inv) => { invites.set(inv.code, inv); },
    findInvite: async (code) => invites.get(code) || null,
    updateUserHousehold: async (userId, householdId) => {
      const u = usersById.get(userId);
      if (u) u.householdId = householdId;
    },
    listHouseholdMembers: async (hh) =>
      [...usersById.values()]
        .filter((u) => u.householdId === hh)
        .map(({ id, name, email }) => ({ id, name, email }))
  };
}

const req = (path, method, body, headers = {}) =>
  new Request('http://x' + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('password hashing, invite codes & validation', () => {
  it('hashes and verifies passwords safely', () => {
    const h = hashPassword('secret123');
    expect(verifyPassword('secret123', h)).toBe(true);
    expect(verifyPassword('wrongpass', h)).toBe(false);
    expect(verifyPassword('secret123', 'malformed')).toBe(false);
    expect(verifyPassword(null, h)).toBe(false);
    expect(verifyPassword('secret123', 'abcd:1234')).toBe(false);
  });

  it('generates 6-char uppercase invite codes without ambiguous chars', () => {
    const code = generateInviteCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it('validates register and login payloads', () => {
    expect(validateRegister(null).error).toBe('invalid_body');
    expect(validateRegister({ name: 'א', email: 'a@b.co', password: 'secret1' }).error).toBe('invalid_name');
    expect(validateRegister({ name: 'אור', email: 'bad', password: 'secret1' }).error).toBe('invalid_email');
    expect(validateRegister({ name: 'אור', email: 'a@b.co', password: '123' }).error).toBe('invalid_password');
    expect(validateRegister({ name: '  אור  עלמיהו ', email: ' OR@Example.com ', password: 'secret1' })).toEqual({
      name: 'אור עלמיהו',
      email: 'or@example.com',
      password: 'secret1'
    });

    expect(validateLogin(null).error).toBe('invalid_body');
    expect(validateLogin({ email: 'bad', password: '123' }).error).toBe('invalid_email');
    expect(validateLogin({ email: 'a@b.co', password: '' }).error).toBe('invalid_password');
    expect(extractToken(req('/api/auth/me', 'GET'))).toBeNull();
  });
});

describe('/api/auth/* handler', () => {
  it('registers, adopts incoming household id, prevents duplicate email, and logs in/out', async () => {
    const store = memoryStore();
    const baseTime = new Date('2026-12-07T18:00:00Z');
    const h = createAuthHandler(store, () => baseTime);

    const reg = await h(req('/api/auth/register', 'POST', {
      name: 'אור',
      email: 'or@fridge.il',
      password: 'password123'
    }, { 'x-household-id': 'hh-existing123' }));
    expect(reg.status).toBe(201);
    const regData = await reg.json();
    expect(regData.user.householdId).toBe('hh-existing123');
    expect(regData.user.passwordHash).toBeUndefined();
    expect(regData.token).toMatch(/^[a-f0-9]{64}$/);

    const dup = await h(req('/api/auth/register', 'POST', {
      name: 'אור 2',
      email: 'OR@fridge.il',
      password: 'password123'
    }));
    expect(dup.status).toBe(409);

    const reg2 = await h(req('/api/auth/register', 'POST', {
      name: 'דנה',
      email: 'dana@fridge.il',
      password: 'password123'
    }));
    expect(reg2.status).toBe(201);
    expect((await reg2.json()).user.householdId).toMatch(/^hh-/);

    const me = await h(req('/api/auth/me', 'GET', undefined, { authorization: `Bearer ${regData.token}` }));
    expect(me.status).toBe(200);
    expect((await me.json()).user.email).toBe('or@fridge.il');

    const loginOk = await h(req('/api/auth/login', 'POST', { email: 'or@fridge.il', password: 'password123' }));
    expect(loginOk.status).toBe(200);
    const loginData = await loginOk.json();
    expect(loginData.user.householdId).toBe('hh-existing123');

    expect((await h(req('/api/auth/login', 'POST', { email: 'or@fridge.il', password: 'wrong' }))).status).toBe(401);
    expect((await h(req('/api/auth/login', 'POST', { email: 'none@fridge.il', password: 'password123' }))).status).toBe(401);

    const out = await h(req('/api/auth/logout', 'POST', undefined, { authorization: `Bearer ${loginData.token}` }));
    expect(out.status).toBe(200);
    const meAfter = await h(req('/api/auth/me', 'GET', undefined, { authorization: `Bearer ${loginData.token}` }));
    expect(meAfter.status).toBe(401);
  });

  it('supports household sharing via /invite, /join, and /members', async () => {
    const store = memoryStore();
    let current = new Date('2026-12-08T10:00:00Z');
    const h = createAuthHandler(store, () => current);

    const u1 = await (await h(req('/api/auth/register', 'POST', {
      name: 'אור', email: 'or@home.il', password: 'password123'
    }))).json();
    const u2 = await (await h(req('/api/auth/register', 'POST', {
      name: 'דנה', email: 'dana@home.il', password: 'password123'
    }))).json();
    expect(u1.user.householdId).not.toBe(u2.user.householdId);

    // User 1 generates an invite code
    const invRes = await h(req('/api/auth/invite', 'POST', undefined, { authorization: `Bearer ${u1.token}` }));
    expect(invRes.status).toBe(201);
    const inv = await invRes.json();
    expect(inv.code).toMatch(/^[A-Z0-9]{6}$/);

    // User 2 joins using the invite code (lowercase + spaces tolerated)
    const joinRes = await h(req('/api/auth/join', 'POST', { code: ` ${inv.code.toLowerCase()} ` }, { authorization: `Bearer ${u2.token}` }));
    expect(joinRes.status).toBe(200);
    const joined = await joinRes.json();
    expect(joined.user.householdId).toBe(u1.user.householdId);

    // Both appear in /members
    const memRes = await h(req('/api/auth/members', 'GET', undefined, { authorization: `Bearer ${u1.token}` }));
    expect(memRes.status).toBe(200);
    const { members } = await memRes.json();
    expect(members.map((m) => m.name)).toEqual(['אור', 'דנה']);

    // Validation & error paths for invite / join / members
    expect((await h(req('/api/auth/invite', 'GET'))).status).toBe(405);
    expect((await h(req('/api/auth/invite', 'POST'))).status).toBe(401);
    expect((await h(req('/api/auth/join', 'GET'))).status).toBe(405);
    expect((await h(req('/api/auth/join', 'POST', { code: inv.code }))).status).toBe(401);
    expect((await h(req('/api/auth/join', 'POST', '{bad', { authorization: `Bearer ${u2.token}` }))).status).toBe(400);
    expect((await h(req('/api/auth/join', 'POST', { code: '12' }, { authorization: `Bearer ${u2.token}` }))).status).toBe(422);
    expect((await h(req('/api/auth/join', 'POST', { code: 'ZZZZZZ' }, { authorization: `Bearer ${u2.token}` }))).status).toBe(404);
    expect((await h(req('/api/auth/members', 'POST'))).status).toBe(405);
    expect((await h(req('/api/auth/members', 'GET'))).status).toBe(401);

    // Expired invite returns 404
    current = new Date(current.getTime() + INVITE_TTL_MS + 1000);
    const expiredRes = await h(req('/api/auth/join', 'POST', { code: inv.code }, { authorization: `Bearer ${u2.token}` }));
    expect(expiredRes.status).toBe(404);
  });

  it('enforces Bearer tokens on household endpoints while allowing anonymous guests', async () => {
    const authStore = memoryStore();
    const now = new Date('2026-12-08T10:00:00Z');
    const authH = createAuthHandler(authStore, () => now);
    const u1 = await (await authH(req('/api/auth/register', 'POST', {
      name: 'אור', email: 'guard@home.il', password: 'password123'
    }, { 'x-household-id': 'hh-owned1234' }))).json();

    // 1. Registered household without Bearer token → 401 auth_required
    const unauth = await resolveHousehold(req('/api/list', 'GET', undefined, { 'x-household-id': 'hh-owned1234' }), authStore, () => now);
    expect(unauth.response.status).toBe(401);

    // 2. Malformed or unknown Bearer token → 401
    expect((await resolveHousehold(req('/api/list', 'GET', undefined, { authorization: 'Bearer short' }), authStore, () => now)).response.status).toBe(401);
    expect((await resolveHousehold(req('/api/list', 'GET', undefined, { authorization: `Bearer ${'a'.repeat(64)}` }), authStore, () => now)).response.status).toBe(401);

    // 3. Valid Bearer token overrides spoofed X-Household-Id
    const authed = await resolveHousehold(req('/api/list', 'GET', undefined, {
      authorization: `Bearer ${u1.token}`,
      'x-household-id': 'hh-spoofed99'
    }), authStore, () => now);
    expect(authed.householdId).toBe('hh-owned1234');

    // 4. Guest household with no registered users is allowed without Bearer token
    const guest = await resolveHousehold(req('/api/list', 'GET', undefined, { 'x-household-id': 'hh-guest9999' }), authStore, () => now);
    expect(guest.householdId).toBe('hh-guest9999');

    // 5. End-to-end check with createListHandler & createBaselineHandler
    const listH = createListHandler({ getItems: async (hh) => [{ name: hh }], replaceItems: async () => {} }, authStore);
    expect((await listH(req('/api/list', 'GET', undefined, { 'x-household-id': 'hh-owned1234' }))).status).toBe(401);
    const okList = await listH(req('/api/list', 'GET', undefined, { authorization: `Bearer ${u1.token}` }));
    expect(okList.status).toBe(200);
    expect((await okList.json()).items[0].name).toBe('hh-owned1234');

    const baseH = createBaselineHandler({ getBaseline: async () => ({ items: [] }), replaceBaseline: async () => {} }, authStore);
    expect((await baseH(req('/api/baseline', 'GET', undefined, { 'x-household-id': 'hh-owned1234' }))).status).toBe(401);
  });

  it('rejects expired sessions, bad methods, bad JSON, missing tokens, and unknown routes', async () => {
    const store = memoryStore();
    let current = new Date('2026-12-07T18:00:00Z');
    const h = createAuthHandler(store, () => current);

    const reg = await (await h(req('/api/auth/register', 'POST', {
      name: 'אור',
      email: 'exp@fridge.il',
      password: 'password123'
    }))).json();

    current = new Date(current.getTime() + SESSION_TTL_MS + 1000);
    expect((await h(req('/api/auth/me', 'GET', undefined, { authorization: `Bearer ${reg.token}` }))).status).toBe(401);

    expect((await h(req('/api/auth/register', 'GET'))).status).toBe(405);
    expect((await h(req('/api/auth/login', 'GET'))).status).toBe(405);
    expect((await h(req('/api/auth/me', 'POST'))).status).toBe(405);
    expect((await h(req('/api/auth/logout', 'GET'))).status).toBe(405);

    expect((await h(req('/api/auth/register', 'POST', '{bad'))).status).toBe(400);
    expect((await h(req('/api/auth/login', 'POST', '{bad'))).status).toBe(400);
    expect((await h(req('/api/auth/register', 'POST', { name: 'a' }))).status).toBe(422);
    expect((await h(req('/api/auth/login', 'POST', { email: 'bad' }))).status).toBe(422);

    expect((await h(req('/api/auth/me', 'GET'))).status).toBe(401);
    expect((await h(req('/api/auth/logout', 'POST'))).status).toBe(401);
    expect((await h(req('/api/auth/unknown', 'GET'))).status).toBe(404);
  });

  it('returns 503 on storage failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = createAuthHandler({
      findUserByEmail: async () => { throw new Error('db down'); }
    });
    expect((await h(req('/api/auth/login', 'POST', { email: 'a@b.co', password: '123' }))).status).toBe(503);
  });
});
