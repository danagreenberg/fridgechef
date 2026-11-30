// Shared Netlify Database client + transaction helper for all functions.
import { getDatabase } from '@netlify/database';

let db;
export const getDb = () => (db ??= getDatabase());

export async function tx(work) {
  const client = await getDb().pool.connect();
  try {
    await client.query('BEGIN');
    const out = await work(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
