// Photo storage with two drivers:
// - Supabase Storage (private bucket) when SUPABASE_URL and SUPABASE_SECRET_KEY are set: used on Render's free plan,
//   where the app's own disk is wiped on every restart.
// - Local disk otherwise (UPLOAD_DIR, a Railway volume, or ./uploads for local development).
const fs = require('fs');
const path = require('path');

// Keep only the origin: people often paste the Data API URL (https://xxxx.supabase.co/rest/v1/) instead of the project URL.
function projectOrigin(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  try { return new URL(/^https?:\/\//.test(v) ? v : `https://${v}`).origin; } catch { return v.replace(/\/+$/, ''); }
}
const SUPABASE_URL = projectOrigin(process.env.SUPABASE_URL);
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'proofs';
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const UPLOAD_DIR = process.env.UPLOAD_DIR
  || (process.env.RAILWAY_VOLUME_MOUNT_PATH ? path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'uploads') : path.join(__dirname, '..', 'uploads'));

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const typeFor = (key) => TYPES[key.split('.').pop()] || 'application/octet-stream';

function headers(extra = {}) {
  // New Supabase secret keys (sb_secret_...) go in the apikey header only; legacy service_role JWTs also need Bearer.
  const h = { apikey: SUPABASE_KEY, ...extra };
  if (SUPABASE_KEY.startsWith('eyJ')) h.Authorization = `Bearer ${SUPABASE_KEY}`;
  return h;
}

async function init() {
  if (!USE_SUPABASE) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    if (process.env.RENDER && process.env.NODE_ENV === 'production') {
      console.warn('[storage] WARNING: photos are on local disk, which Render wipes on restart. Set SUPABASE_URL and SUPABASE_SECRET_KEY.');
    }
    return `local disk (${UPLOAD_DIR})`;
  }
  // Create the private bucket on first start; "already exists" is fine.
  const r = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 5 * 1024 * 1024 }),
  });
  if (!r.ok) {
    const text = await r.text();
    if (!/already exists|Duplicate|409/i.test(text) && r.status !== 409) {
      throw new Error(`Supabase Storage setup failed (${r.status}): ${text.slice(0, 200)}. Check SUPABASE_URL and SUPABASE_SECRET_KEY.`);
    }
  }
  return `Supabase Storage bucket "${BUCKET}"`;
}

async function save(key, buffer) {
  if (!USE_SUPABASE) {
    fs.writeFileSync(path.join(UPLOAD_DIR, key), buffer);
    return;
  }
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${key}`, {
    method: 'POST',
    headers: headers({ 'Content-Type': typeFor(key), 'x-upsert': 'false', 'Cache-Control': '86400' }),
    body: buffer,
  });
  if (!r.ok) throw new Error(`Photo upload to storage failed (${r.status})`);
}

// Returns { buffer, type } or null when missing.
async function read(key) {
  if (!USE_SUPABASE) {
    const file = path.join(UPLOAD_DIR, key);
    if (!fs.existsSync(file)) return null;
    return { buffer: fs.readFileSync(file), type: typeFor(key) };
  }
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${key}`, { headers: headers() });
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) throw new Error(`Photo download failed (${r.status})`);
  return { buffer: Buffer.from(await r.arrayBuffer()), type: typeFor(key) };
}

async function remove(key) {
  try {
    if (!USE_SUPABASE) {
      fs.rmSync(path.join(UPLOAD_DIR, key), { force: true });
      return;
    }
    await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
      method: 'DELETE',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [key] }),
    });
  } catch (err) {
    console.error('[storage] delete failed', err.message);
  }
}

module.exports = { init, save, read, remove, USE_SUPABASE };
