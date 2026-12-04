import pg from 'pg';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const { Pool } = pg;
function connectionString() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL.trim();
  if (process.env.DATABASE_URL_FILE) return readFileSync(process.env.DATABASE_URL_FILE, 'utf8').trim();
  throw new Error('Falta DATABASE_URL o DATABASE_URL_FILE');
}
const pool = new Pool({
  connectionString: connectionString(),
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  application_name: 'lucian-production-api',
});
pool.on('error', (error) => console.error('[postgres]', error));

export const query = (text, params = []) => pool.query(text, params);
export const closeDb = () => pool.end();
export const newToken = () => crypto.randomUUID();
export async function health() { const result = await query('select now() as now'); return result.rows[0]; }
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
