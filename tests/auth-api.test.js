import { describe, it, expect, vi } from 'vitest';
import {
  createAuthHandler,
  hashPassword,
  verifyPassword,
  validateRegister,
  validateLogin,
  extractToken,
  SESSION_TTL_MS
} from '../netlify/functions/lib/auth-api.mjs';

function memoryStore() {
  const usersByEmail = new Map();
  const usersById = new Map();
  const sessions = new Map();
  return {
    usersByEmail,
    sessions,
    findUserByEmail: async (email) => usersByEmail.get(email) || null,
    createUserWithSession: async (user, token, expiresAt) => {
      usersByEmail.set(user.email, user);
      usersById.set(user.id, user);
      sessions.set(token, { expiresAt, user });
    },
    createSession: async (userId, token, expiresAt) => {
      sessions.set(token, { expiresAt, user: usersById.get(userId) });
    },
    findSession: async (token) => sessions.get(token) || null,
    deleteSession: async (token) => { sessions.delete(token); }
  };
}

const req = (path, method, body, headers = {}) =>
  new Request('http://x' + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
  });

describe('password hashing & validation', () => {
  it('hashes and verifies passwords safely', () => {
    const h = hashPassword('secret123');
    expect(verifyPassword('secret123', h)).toBe(true);
    expect(verifyPassword('wrongpass', h)).toBe(false);
    expect(verifyPassword('secret123', 'malformed')).toBe(false);
    expect(verifyPassword(null, h)).toBe(false);
    expect(verifyPassword('secret123', 'abcd:1234')).toBe(false);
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

    // Duplicate email rejected with 409
    const dup = await h(req('/api/auth/register', 'POST', {
      name: 'אור 2',
      email: 'OR@fridge.il',
      password: 'password123'
    }));
    expect(dup.status).toBe(409);

    // Register without incoming household id generates a new one
    const reg2 = await h(req('/api/auth/register', 'POST', {
      name: 'דנה',
      email: 'dana@fridge.il',
      password: 'password123'
    }));
    expect(reg2.status).toBe(201);
    expect((await reg2.json()).user.householdId).toMatch(/^hh-/);

    // /me works with valid token
    const me = await h(req('/api/auth/me', 'GET', undefined, { authorization: `Bearer ${regData.token}` }));
    expect(me.status).toBe(200);
    expect((await me.json()).user.email).toBe('or@fridge.il');

    // /login succeeds with correct password and rejects wrong password / unknown email
    const loginOk = await h(req('/api/auth/login', 'POST', { email: 'or@fridge.il', password: 'password123' }));
    expect(loginOk.status).toBe(200);
    const loginData = await loginOk.json();
    expect(loginData.user.householdId).toBe('hh-existing123');

    expect((await h(req('/api/auth/login', 'POST', { email: 'or@fridge.il', password: 'wrong' }))).status).toBe(401);
    expect((await h(req('/api/auth/login', 'POST', { email: 'none@fridge.il', password: 'password123' }))).status).toBe(401);

    // /logout revokes token so /me returns 401 afterwards
    const out = await h(req('/api/auth/logout', 'POST', undefined, { authorization: `Bearer ${loginData.token}` }));
    expect(out.status).toBe(200);
    const meAfter = await h(req('/api/auth/me', 'GET', undefined, { authorization: `Bearer ${loginData.token}` }));
    expect(meAfter.status).toBe(401);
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

    // Advance past 30-day TTL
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
