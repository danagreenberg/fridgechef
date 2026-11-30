import { getDb, tx } from './lib/db.mjs';
import { createBaselineHandler } from './lib/household-api.mjs';

export default createBaselineHandler({
  async getBaseline(h) {
    const rows = await getDb().sql`
      SELECT name_key, qty, category FROM baseline_items
      WHERE household_id = ${h} ORDER BY position`;
    return rows.map((r) => ({ key: r.name_key, name: r.name_key, qty: r.qty, cat: r.category || undefined }));
  },
  replaceBaseline(h, items) {
    return tx(async (c) => {
      await c.query('DELETE FROM baseline_items WHERE household_id = $1', [h]);
      for (const [i, it] of items.entries()) {
        await c.query(
          'INSERT INTO baseline_items (household_id, name_key, qty, category, position) VALUES ($1, $2, $3, $4, $5)',
          [h, it.key, it.qty, it.cat ?? null, i]
        );
      }
    });
  }
});
export const config = { path: '/api/baseline' };
