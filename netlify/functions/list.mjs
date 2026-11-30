// GET /api/list  → this household's shopping list
// PUT /api/list  → replace it ({ items: [{ name, qty, sources }] })
// Household is identified by the X-Household-Id header; every query filters by it.
import { getDatabase } from '@netlify/database';
import { createListHandler } from './lib/list-api.mjs';

let db;
const getDb = () => (db ??= getDatabase());

const store = {
  async getItems(householdId) {
    const rows = await getDb().sql`
      SELECT name_key, qty, sources FROM list_items
      WHERE household_id = ${householdId}
      ORDER BY position, updated_at`;
    return rows.map((r) => ({ key: r.name_key, name: r.name_key, qty: r.qty, sources: r.sources }));
  },
  async replaceItems(householdId, items) {
    const client = await getDb().pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM list_items WHERE household_id = $1', [householdId]);
      for (const [i, it] of items.entries()) {
        await client.query(
          'INSERT INTO list_items (household_id, name_key, qty, sources, position) VALUES ($1, $2, $3, $4, $5)',
          [householdId, it.key, it.qty, it.sources, i]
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

export default createListHandler(store);
export const config = { path: '/api/list' };
