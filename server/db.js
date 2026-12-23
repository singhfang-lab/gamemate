import fs from 'node:fs';
import pg from 'pg';
import { config } from './config.js';
pg.types.setTypeParser(20, Number); // bigint
export const pool = new pg.Pool({ connectionString: config.database, max: 15 });
pool.on('error', (e) => console.error('db', e.message));
export const q = async (text, args) => (await pool.query(text, args)).rows;
export const one = async (text, args) => (await q(text, args))[0];
/** 一组操作要么全成，要么全不算 */
export async function tx(work) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const run = async (t, a) => (await c.query(t, a)).rows;
    const out = await work(run, async (t, a) => (await run(t, a))[0]);
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
}
export const migrate = async () => {
  const c = await pool.connect();
  try { await c.query('select pg_advisory_lock(7061)'); await c.query(fs.readFileSync(new URL('schema.sql', import.meta.url), 'utf8')); } finally { await c.query('select pg_advisory_unlock(7061)').catch(() => {}); c.release(); }
};
