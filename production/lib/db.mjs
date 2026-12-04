import pg from 'pg';
import crypto from 'node:crypto';

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  application_name: 'lucian-production-api',
});
pool.on('error', (error) => console.error('[postgres]', error));

export const query = (text, params = []) => pool.query(text, params);
export const closeDb = () => pool.end();
export const newToken = () => crypto.randomUUID();

export async function health() {
  const result = await query('select now() as now');
  return result.rows[0];
}

export async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
