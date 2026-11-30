// GET /api/baseline  → this household's preferred store & baseline fridge inventory
// PUT /api/baseline  → replace them ({ store, items: [{ name, cat, qty }] })
// Household is identified by the X-Household-Id header; every query filters by it.
import { getDatabase } from '@netlify/database';
import { createBaselineHandler, DEFAULT_STORE } from './lib/baseline-api.mjs';

let db;
const getDb = () => (db ??= getDatabase());

const store = {
  async getBaseline(householdId) {
    const [settings, rows] = await Promise.all([
      getDb().sql`SELECT store FROM households WHERE household_id = ${householdId}`,
      getDb().sql`
        SELECT name_key, cat, qty FROM baseline_items
        WHERE household_id = ${householdId}
        ORDER BY position, updated_at`
    ]);
    return {
      store: settings[0]?.store || DEFAULT_STORE,
      items: rows.map((r) => ({ name: r.name_key, cat: r.cat, qty: r.qty }))
    };
  },
  async saveBaseline(householdId, storeName, items) {
    const client = await getDb().pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO households (household_id, store, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (household_id) DO UPDATE SET store = EXCLUDED.store, updated_at = NOW()`,
        [householdId, storeName]
      );
      await client.query('DELETE FROM baseline_items WHERE household_id = $1', [householdId]);
      for (const [i, it] of items.entries()) {
        await client.query(
          'INSERT INTO baseline_items (household_id, name_key, cat, qty, position) VALUES ($1, $2, $3, $4, $5)',
          [householdId, it.name, it.cat, it.qty, i]
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
};

export default createBaselineHandler(store);
export const config = { path: '/api/baseline' };
