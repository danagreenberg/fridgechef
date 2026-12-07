// /api/auth/register  POST — create account + session
// /api/auth/login     POST — verify credentials + session
// /api/auth/me        GET  — return current logged-in user
// /api/auth/logout    POST — revoke current session token
import { getDb, tx } from './lib/db.mjs';
import { createAuthHandler } from './lib/auth-api.mjs';

const mapUser = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  passwordHash: r.password_hash,
  householdId: r.household_id
});

const store = {
  async findUserByEmail(email) {
    const rows = await getDb().sql`
      SELECT id, name, email, password_hash, household_id
      FROM users WHERE email = ${email} LIMIT 1`;
    return rows[0] ? mapUser(rows[0]) : null;
  },
  async createUserWithSession(user, token, expiresAt) {
    await tx(async (client) => {
      await client.query(
        'INSERT INTO users (id, email, name, password_hash, household_id) VALUES ($1, $2, $3, $4, $5)',
        [user.id, user.email, user.name, user.passwordHash, user.householdId]
      );
      await client.query(
        'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
        [token, user.id, expiresAt]
      );
    });
  },
  async createSession(userId, token, expiresAt) {
    await getDb().sql`
      INSERT INTO sessions (token, user_id, expires_at)
      VALUES (${token}, ${userId}, ${expiresAt})`;
  },
  async findSession(token) {
    const rows = await getDb().sql`
      SELECT s.expires_at, u.id, u.name, u.email, u.password_hash, u.household_id
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ${token} LIMIT 1`;
    if (!rows[0]) return null;
    return { expiresAt: rows[0].expires_at, user: mapUser(rows[0]) };
  },
  async deleteSession(token) {
    await getDb().sql`DELETE FROM sessions WHERE token = ${token}`;
  }
};

export default createAuthHandler(store);
export const config = { path: '/api/auth/*' };
