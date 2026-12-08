// GET /api/list  → this household's shopping list
// PUT /api/list  → replace it ({ items: [{ name, qty, sources }] })
// Enforces Bearer session token for registered households; falls back to X-Household-Id for guests.
import { getDb, tx } from './lib/db.mjs';
import { dbAuthStore } from './lib/auth-store.mjs';
import { createListHandler } from './lib/list-api.mjs';

export default createListHandler({
  async getItems(h) {
    const rows = await getDb().sql`
      SELECT name_key, qty, sources FROM list_items
      WHERE household_id = ${h}
      ORDER BY position, updated_at`;
    return rows.map((r) => ({ key: r.name_key, name: r.name_key, qty: r.qty, sources: r.sources }));
  },
  replaceItems(h, items) {
    return tx(async (c) => {
      await c.query('DELETE FROM list_items WHERE household_id = $1', [h]);
      for (const [i, it] of items.entries()) {
        await c.query(
          'INSERT INTO list_items (household_id, name_key, qty, sources, position) VALUES ($1, $2, $3, $4, $5)',
          [h, it.key, it.qty, it.sources, i]
        );
      }
    });
  }
}, dbAuthStore);
export const config = { path: '/api/list' };
