import { getDb, tx } from './lib/db.mjs';
import { dbAuthStore } from './lib/auth-store.mjs';
import { createOrdersHandler } from './lib/household-api.mjs';

export default createOrdersHandler({
  async listOrders(h) {
    const rows = await getDb().sql`
      SELECT o.id, o.created_at, i.name_key
      FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.household_id = ${h}
      ORDER BY o.created_at`;
    const byId = new Map();
    for (const r of rows) {
      if (!byId.has(r.id)) byId.set(r.id, { createdAt: r.created_at, items: [] });
      byId.get(r.id).items.push({ name: r.name_key });
    }
    return [...byId.values()];
  },
  addOrder(h, { store, items }) {
    return tx(async (c) => {
      const { rows } = await c.query(
        'INSERT INTO orders (household_id, store) VALUES ($1, $2) RETURNING id, created_at',
        [h, store || null]
      );
      for (const it of items) {
        await c.query('INSERT INTO order_items (order_id, name_key, qty) VALUES ($1, $2, $3)', [rows[0].id, it.key, it.qty]);
      }
      return { id: rows[0].id, createdAt: rows[0].created_at, items: items.length };
    });
  }
}, undefined, dbAuthStore);
export const config = { path: '/api/orders' };
