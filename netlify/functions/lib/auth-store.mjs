// Shared Postgres store for authentication, sessions, household ownership checks,
// and household invite codes. Used by auth.mjs, list.mjs, baseline.mjs, and orders.mjs.
import { getDb, tx } from './db.mjs';

const mapUser = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  passwordHash: r.password_hash,
  householdId: r.household_id
});

export const dbAuthStore = {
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
  },
  async householdHasUsers(householdId) {
    const rows = await getDb().sql`
      SELECT 1 FROM users WHERE household_id = ${householdId} LIMIT 1`;
    return rows.length > 0;
  },
  async createInvite({ code, householdId, createdBy, expiresAt }) {
    await getDb().sql`
      INSERT INTO household_invites (code, household_id, created_by, expires_at)
      VALUES (${code}, ${householdId}, ${createdBy}, ${expiresAt})`;
  },
  async findInvite(code) {
    const rows = await getDb().sql`
      SELECT code, household_id, created_by, expires_at
      FROM household_invites WHERE code = ${code} LIMIT 1`;
    if (!rows[0]) return null;
    return {
      code: rows[0].code,
      householdId: rows[0].household_id,
      createdBy: rows[0].created_by,
      expiresAt: rows[0].expires_at
    };
  },
  async updateUserHousehold(userId, householdId) {
    await getDb().sql`
      UPDATE users SET household_id = ${householdId} WHERE id = ${userId}`;
  },
  async listHouseholdMembers(householdId) {
    const rows = await getDb().sql`
      SELECT id, name, email FROM users
      WHERE household_id = ${householdId}
      ORDER BY created_at`;
    return rows.map((r) => ({ id: r.id, name: r.name, email: r.email }));
  }
};
