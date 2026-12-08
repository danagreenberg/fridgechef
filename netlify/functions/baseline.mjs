import { getDb, tx } from './lib/db.mjs';
import { dbAuthStore } from './lib/auth-store.mjs';
import { createBaselineHandler } from './lib/household-api.mjs';

export default createBaselineHandler({
  async getBaseline(h) {
    const [settings, rows] = await Promise.all([
      getDb().sql`SELECT store FROM households WHERE household_id = ${h}`,
      getDb().sql`
        SELECT name_key, qty, category FROM baseline_items
        WHERE household_id = ${h} ORDER BY position`
    ]);
    return {
      store: settings[0]?.store,
      items: rows.map((r) => ({ key: r.name_key, name: r.name_key, qty: r.qty, cat: r.category || undefined }))
    };
  },
  replaceBaseline(h, items, storeName) {
    return tx(async (c) => {
      if (storeName) {
        await c.query(
          `INSERT INTO households (household_id, store) VALUES ($1, $2)
           ON CONFLICT (household_id) DO UPDATE SET store = EXCLUDED.store, updated_at = NOW()`,
          [h, storeName]
        );
      }
      await c.query('DELETE FROM baseline_items WHERE household_id = $1', [h]);
      for (const [i, it] of items.entries()) {
        await c.query(
          'INSERT INTO baseline_items (household_id, name_key, qty, category, position) VALUES ($1, $2, $3, $4, $5)',
          [h, it.key, it.qty, it.cat ?? null, i]
        );
      }
    });
  }
}, dbAuthStore);
export const config = { path: '/api/baseline' };
