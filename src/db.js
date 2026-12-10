const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const url = process.env.DATABASE_URL || 'postgres://localhost:5432/pawpact';
// Supabase (and most hosted databases) require SSL; Railway's private network and local Postgres don't.
const needsSsl = process.env.PGSSL === 'true' || (process.env.PGSSL !== 'false' && /supabase\.(co|com)|pooler\./.test(url));

const pool = new Pool({
  connectionString: url,
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
  max: Number(process.env.PG_POOL_MAX) || 5, // small: Supabase's free pooler allows a limited number of connections
});
pool.on('error', (err) => console.error('[db] idle client error', err.message));

async function query(text, params) {
  return pool.query(text, params);
}

async function one(text, params) {
  const { rows } = await pool.query(text, params);
  return rows[0] || null;
}

async function many(text, params) {
  const { rows } = await pool.query(text, params);
  return rows;
}

async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
}

async function track(userId, name, properties = {}) {
  try {
    await pool.query('INSERT INTO events (user_id, name, properties) VALUES ($1, $2, $3)', [userId || null, name, properties]);
  } catch (err) {
    console.error('[events] failed to record', name, err.message);
  }
}

module.exports = { pool, query, one, many, tx, migrate, track };
