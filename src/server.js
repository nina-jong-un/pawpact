const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const bcrypt = require('bcryptjs');
const multer = require('multer');

const db = require('./db');
const { initPush, getPublicKey, notify } = require('./push');
const { leaderboard, streakFor, localToday } = require('./packs');
const { pointsForCheckin, bonusForStreak } = require('./scoring');
const { computeMetrics, latencyMiddleware } = require('./metrics');
const { startJobs, sendReminders, announceWinners } = require('./jobs');
const storage = require('./storage');
const mailer = require('./email');

const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_AGE_MIN = 15;
const FLAGS_FOR_REVIEW = 2;
const FRIEND_PUSH_PER_HOUR = 3;
const REACTIONS = ['🔥', '💪', '👏', '😹', '🐶'];
const GOAL_TEMPLATES = {
  study: { name: 'Study', emoji: '📚', cadence: 'daily', target_per_period: 2, max_per_day: 3, points: 10 },
  gym: { name: 'Gym or cardio', emoji: '🏋️', cadence: 'weekly', target_per_period: 4, max_per_day: 1, points: 15 },
  run: { name: 'Run', emoji: '🏃', cadence: 'weekly', target_per_period: 3, max_per_day: 1, points: 15 },
  read: { name: 'Read', emoji: '📖', cadence: 'daily', target_per_period: 1, max_per_day: 1, points: 10 },
  water: { name: 'Drink water', emoji: '💧', cadence: 'daily', target_per_period: 1, max_per_day: 1, points: 5 },
};

const app = express();
app.set('trust proxy', 1); // Railway terminates HTTPS at its proxy
app.use(express.json({ limit: '100kb' }));
app.use(latencyMiddleware);

// Session secret: SESSION_SECRET if set, otherwise one generated once and kept in the database,
// so logins survive restarts without extra setup. The middleware is created in main().
let sessionMiddleware = null;
async function initSessions() {
  let secret = process.env.SESSION_SECRET;
  if (!secret) {
    await db.query("INSERT INTO app_settings (key, value) VALUES ('session_secret', $1) ON CONFLICT (key) DO NOTHING", [crypto.randomBytes(32).toString('hex')]);
    secret = (await db.one("SELECT value FROM app_settings WHERE key = 'session_secret'")).value;
  }
  sessionMiddleware = session({
    store: new PgSession({ pool: db.pool, createTableIfMissing: true }),
    secret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: IS_PROD, maxAge: 30 * 24 * 60 * 60 * 1000 },
  });
}
app.use((req, res, next) => sessionMiddleware(req, res, next));

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// Logged in AND email verified. requireLogin only checks the login (used by the verification routes).
function requireLogin(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please log in' });
  next();
}
async function requireUser(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: 'Please log in' });
  if (req.session.verified === undefined) {
    const u = await db.one('SELECT email_verified FROM users WHERE id = $1', [req.session.userId]);
    if (!u) return res.status(401).json({ error: 'Please log in' });
    req.session.verified = u.email_verified;
  }
  if (!req.session.verified) return res.status(403).json({ error: 'Please verify your email first', needs_verification: true });
  next();
}

// ---------- email verification (one-time code) ----------
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;
const hashOtp = (userId, code) => crypto.createHash('sha256').update(`${userId}:${code}`).digest('hex');

async function sendOtp(user) {
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.query(
    `UPDATE users SET otp_hash = $2, otp_expires_at = now() + make_interval(mins => $3), otp_attempts = 0, otp_sent_at = now()
      WHERE id = $1`, [user.id, hashOtp(user.id, code), OTP_TTL_MIN]);
  await mailer.sendEmail({
    to: user.email, toName: user.display_name, subject: `${code} is your PawPact code`,
    heading: `Hi ${user.display_name}, here's your code`, big: code,
    body: `Enter this code in PawPact to verify your email. It expires in ${OTP_TTL_MIN} minutes.<br><br>If you didn't sign up, you can ignore this email.`,
    userId: user.id, kind: 'otp', priority: 'high',
  });
  await db.track(user.id, 'otp_sent');
}

async function membership(packId, userId) {
  const m = await db.one(
    `SELECT p.*, m.role, m.muted FROM packs p JOIN pack_members m ON m.pack_id = p.id
      WHERE p.id = $1 AND m.user_id = $2`, [packId, userId]);
  if (!m) fail(404, 'Pack not found');
  return m;
}

async function isAdmin(user) {
  const list = (process.env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.length) return list.includes(user.email.toLowerCase());
  const first = await db.one('SELECT MIN(id) AS id FROM users');
  return first && first.id === user.id; // default: whoever signed up first
}

// Postgres must understand the time zone (browsers sometimes report legacy names like Asia/Calcutta).
const TZ_ALIASES = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires' };
let pgZones = new Set();
async function loadTimezones() {
  pgZones = new Set((await db.many('SELECT name FROM pg_timezone_names')).map((r) => r.name));
}
function normalizeTimezone(tz) {
  if (typeof tz !== 'string' || !tz) return null;
  if (pgZones.has(tz)) return tz;
  const alias = TZ_ALIASES[tz];
  return alias && pgZones.has(alias) ? alias : null;
}

function inviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(6), (b) => alphabet[b % alphabet.length]).join('');
}

function publicUser(u) {
  return {
    id: u.id, email: u.email, display_name: u.display_name, avatar_kind: u.avatar_kind, avatar_color: u.avatar_color,
    timezone: u.timezone, reminder_time: u.reminder_time ? u.reminder_time.slice(0, 5) : null,
    email_verified: u.email_verified, email_friends: u.email_friends, email_reminders: u.email_reminders,
  };
}

// Simple in-memory limiter for login and sign-up (20 tries per 10 minutes per IP).
const attempts = new Map();
function authLimiter(req, res, next) {
  const now = Date.now();
  const list = (attempts.get(req.ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  attempts.set(req.ip, list);
  if (list.length > 20) return res.status(429).json({ error: 'Too many tries. Take a little cat nap and try again in a few minutes.' });
  next();
}

async function joinPack(userId, code) {
  const pack = await db.one('SELECT * FROM packs WHERE invite_code = $1', [String(code || '').trim().toUpperCase()]);
  if (!pack) fail(404, "That invite code doesn't match any pack");
  const count = await db.one('SELECT COUNT(*)::int AS c FROM pack_members WHERE pack_id = $1', [pack.id]);
  const already = await db.one('SELECT 1 FROM pack_members WHERE pack_id = $1 AND user_id = $2', [pack.id, userId]);
  if (already) return pack;
  if (count.c >= 20) fail(400, 'This pack is full (20 members max)');
  await db.query('INSERT INTO pack_members (pack_id, user_id) VALUES ($1, $2)', [pack.id, userId]);
  await db.track(userId, 'pack_joined', { pack_id: pack.id });
  const me = await db.one('SELECT display_name FROM users WHERE id = $1', [userId]);
  const others = await db.many('SELECT user_id FROM pack_members WHERE pack_id = $1 AND user_id <> $2 AND NOT muted', [pack.id, userId]);
  for (const o of others) {
    await notify(o.user_id, 'member_joined', { title: `${me.display_name} joined ${pack.name} 🐾`, body: 'Say hi with a reaction on their first check-in!', url: '/#/leaderboard' });
  }
  return pack;
}

// ---------- health ----------

app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ ok: true, db: 'up', uptime_s: Math.round(process.uptime()) });
  } catch (err) {
    res.status(503).json({ ok: false, db: 'down' });
  }
});

// ---------- auth ----------

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  const { email, password, display_name, avatar_kind, avatar_color, timezone, invite_code } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) fail(400, 'Please enter a valid email');
  if (String(password || '').length < 8) fail(400, 'Password needs at least 8 characters');
  const name = String(display_name || '').trim().slice(0, 30);
  if (!name) fail(400, 'Pick a display name');
  if (await db.one('SELECT 1 FROM users WHERE email = $1', [cleanEmail])) fail(409, 'That email already has an account. Try logging in.');
  const hash = await bcrypt.hash(password, 10);
  // With email configured, new accounts must confirm a one-time code before using the app.
  const user = await db.one(
    `INSERT INTO users (email, password_hash, display_name, avatar_kind, avatar_color, timezone, reminder_time, email_verified)
     VALUES ($1, $2, $3, $4, $5, $6, '20:00', $7) RETURNING *`,
    [cleanEmail, hash, name, avatar_kind === 'dog' ? 'dog' : 'cat', String(avatar_color || 'peach').slice(0, 20), normalizeTimezone(timezone) || 'UTC', !mailer.ENABLED]
  );
  req.session.userId = user.id;
  req.session.verified = user.email_verified;
  await db.track(user.id, 'signup_completed', { via_invite: Boolean(invite_code) });
  let joined = null;
  if (!user.email_verified) {
    if (invite_code) req.session.pendingInvite = String(invite_code).trim().toUpperCase();
    await sendOtp(user);
  } else if (invite_code) {
    try { joined = await joinPack(user.id, invite_code); } catch { /* bad code: they can join later */ }
  }
  res.json({ user: publicUser(user), joined_pack_id: joined ? joined.id : null, needs_verification: !user.email_verified });
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  const user = await db.one('SELECT * FROM users WHERE email = $1', [String(email || '').trim().toLowerCase()]);
  if (!user || !(await bcrypt.compare(String(password || ''), user.password_hash))) fail(401, "Email or password doesn't match");
  req.session.userId = user.id;
  req.session.verified = user.email_verified;
  if (!user.email_verified && (!user.otp_sent_at || Date.now() - new Date(user.otp_sent_at) > OTP_RESEND_SECONDS * 1000)) {
    await sendOtp(user);
  }
  res.json({ user: publicUser(user), needs_verification: !user.email_verified });
});

app.post('/api/auth/verify', requireLogin, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!user) fail(401, 'Please log in');
  if (user.email_verified) { req.session.verified = true; return res.json({ user: publicUser(user) }); }
  const code = String((req.body || {}).code || '').replace(/\D/g, '');
  if (!user.otp_hash || !user.otp_expires_at || new Date(user.otp_expires_at) < new Date()) fail(400, 'That code has expired. Tap "Send a new code".');
  if (user.otp_attempts >= OTP_MAX_ATTEMPTS) fail(429, 'Too many wrong tries. Tap "Send a new code".');
  if (hashOtp(user.id, code) !== user.otp_hash) {
    await db.query('UPDATE users SET otp_attempts = otp_attempts + 1 WHERE id = $1', [user.id]);
    await db.track(user.id, 'otp_failed');
    fail(400, `That code doesn't match. ${OTP_MAX_ATTEMPTS - user.otp_attempts - 1} tries left.`);
  }
  const verified = await db.one(
    'UPDATE users SET email_verified = true, otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE id = $1 RETURNING *', [user.id]);
  req.session.verified = true;
  await db.track(user.id, 'email_verified');
  let joined = null;
  if (req.session.pendingInvite) {
    try { joined = await joinPack(user.id, req.session.pendingInvite); } catch { /* bad code */ }
    delete req.session.pendingInvite;
  }
  res.json({ user: publicUser(verified), joined_pack_id: joined ? joined.id : null });
});

app.post('/api/auth/resend', requireLogin, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!user) fail(401, 'Please log in');
  if (user.email_verified) return res.json({ ok: true });
  const wait = user.otp_sent_at ? OTP_RESEND_SECONDS - Math.floor((Date.now() - new Date(user.otp_sent_at)) / 1000) : 0;
  if (wait > 0) fail(429, `Please wait ${wait} seconds before asking for a new code.`);
  await sendOtp(user);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// ---------- me ----------

app.get('/api/me', requireLogin, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!user) { req.session.destroy(() => {}); return res.status(401).json({ error: 'Please log in' }); }
  const packs = await db.many(
    `SELECT p.id, p.name, p.invite_code, p.timezone, m.role, m.muted FROM packs p
       JOIN pack_members m ON m.pack_id = p.id WHERE m.user_id = $1 ORDER BY m.joined_at`, [user.id]);
  const unread = await db.one('SELECT COUNT(*)::int AS c FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]);
  req.session.verified = user.email_verified;
  if (req.query.open && user.email_verified) await db.track(user.id, 'app_opened', { source: String(req.query.open).slice(0, 20) });
  res.json({
    user: publicUser(user), packs: user.email_verified ? packs : [], unread: unread.c, is_admin: await isAdmin(user),
    vapid_public_key: getPublicKey(), needs_verification: !user.email_verified, email_enabled: mailer.ENABLED,
  });
});

app.patch('/api/me', requireUser, async (req, res) => {
  const b = req.body || {};
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  const name = b.display_name !== undefined ? String(b.display_name).trim().slice(0, 30) || user.display_name : user.display_name;
  const kind = b.avatar_kind === 'dog' || b.avatar_kind === 'cat' ? b.avatar_kind : user.avatar_kind;
  const color = b.avatar_color ? String(b.avatar_color).slice(0, 20) : user.avatar_color;
  const tz = normalizeTimezone(b.timezone) || user.timezone;
  let reminder = user.reminder_time;
  if (b.reminder_time !== undefined) {
    if (b.reminder_time === null || b.reminder_time === '') reminder = null;
    else if (/^([01]\d|2[0-3]):[0-5]\d$/.test(b.reminder_time)) reminder = b.reminder_time;
    else fail(400, 'Reminder time should look like 20:00');
  }
  const emailFriends = typeof b.email_friends === 'boolean' ? b.email_friends : user.email_friends;
  const emailReminders = typeof b.email_reminders === 'boolean' ? b.email_reminders : user.email_reminders;
  const updated = await db.one(
    `UPDATE users SET display_name = $2, avatar_kind = $3, avatar_color = $4, timezone = $5, reminder_time = $6,
            last_reminded_on = CASE WHEN reminder_time IS DISTINCT FROM $6::time THEN NULL ELSE last_reminded_on END,
            email_friends = $7, email_reminders = $8
      WHERE id = $1 RETURNING *`,
    [user.id, name, kind, color, tz, reminder, emailFriends, emailReminders]);
  if (emailFriends !== user.email_friends || emailReminders !== user.email_reminders) {
    await db.track(user.id, 'email_settings_changed', { email_friends: emailFriends, email_reminders: emailReminders });
  }
  if (b.reminder_time !== undefined && reminder === null && user.reminder_time) await db.track(user.id, 'reminders_disabled');
  res.json({ user: publicUser(updated) });
});

// ---------- packs ----------

app.get('/api/goal-templates', (req, res) => res.json(GOAL_TEMPLATES));

app.post('/api/packs', requireUser, async (req, res) => {
  const { name, timezone, templates = [] } = req.body || {};
  const packName = String(name || '').trim().slice(0, 40);
  if (!packName) fail(400, 'Give your pack a name');
  const user = await db.one('SELECT timezone FROM users WHERE id = $1', [req.session.userId]);
  const pack = await db.tx(async (c) => {
    let code = inviteCode();
    while ((await c.query('SELECT 1 FROM packs WHERE invite_code = $1', [code])).rowCount) code = inviteCode();
    const { rows: [p] } = await c.query(
      'INSERT INTO packs (name, invite_code, owner_id, timezone, last_winner_week) VALUES ($1, $2, $3, $4, NULL) RETURNING *',
      [packName, code, req.session.userId, normalizeTimezone(timezone) || user.timezone]);
    await c.query("INSERT INTO pack_members (pack_id, user_id, role) VALUES ($1, $2, 'owner')", [p.id, req.session.userId]);
    for (const key of templates) {
      const t = GOAL_TEMPLATES[key];
      if (!t) continue;
      await c.query(
        'INSERT INTO goals (pack_id, name, emoji, cadence, target_per_period, max_per_day, points) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [p.id, t.name, t.emoji, t.cadence, t.target_per_period, t.max_per_day, t.points]);
    }
    return p;
  });
  await db.track(req.session.userId, 'pack_created', { pack_id: pack.id, templates });
  res.json({ pack });
});

app.post('/api/packs/join', requireUser, async (req, res) => {
  const pack = await joinPack(req.session.userId, (req.body || {}).code);
  res.json({ pack });
});

app.get('/api/invite/:code', async (req, res) => {
  const pack = await db.one(
    `SELECT p.name, (SELECT COUNT(*)::int FROM pack_members WHERE pack_id = p.id) AS members
       FROM packs p WHERE invite_code = $1`, [String(req.params.code).toUpperCase()]);
  if (!pack) fail(404, 'Invite not found');
  res.json(pack);
});

app.get('/api/packs/:id', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  const today = await localToday(pack.timezone);
  const goals = await db.many(
    `SELECT g.*,
            (SELECT COUNT(*)::int FROM checkins c WHERE c.goal_id = g.id AND c.user_id = $2 AND c.status <> 'removed'
               AND (c.created_at AT TIME ZONE $3)::date = $4::date) AS my_today,
            (SELECT COUNT(*)::int FROM checkins c WHERE c.goal_id = g.id AND c.user_id = $2 AND c.status <> 'removed'
               AND c.created_at >= (date_trunc('week', now() AT TIME ZONE $3)) AT TIME ZONE $3) AS my_week
       FROM goals g WHERE g.pack_id = $1 AND NOT g.archived ORDER BY g.id`,
    [pack.id, req.session.userId, pack.timezone, today]);
  const board = await leaderboard(pack, 'week');
  const me = board.find((m) => m.id === req.session.userId);
  res.json({
    pack: { id: pack.id, name: pack.name, invite_code: pack.invite_code, timezone: pack.timezone, role: pack.role, muted: pack.muted, owner_id: pack.owner_id },
    goals,
    me: me || null,
    leaderboard: board,
  });
});

app.patch('/api/packs/:id/mute', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  const muted = Boolean((req.body || {}).muted);
  await db.query('UPDATE pack_members SET muted = $3 WHERE pack_id = $1 AND user_id = $2', [pack.id, req.session.userId, muted]);
  await db.track(req.session.userId, muted ? 'pack_muted' : 'pack_unmuted', { pack_id: pack.id });
  res.json({ muted });
});

app.post('/api/packs/:id/leave', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  if (pack.role === 'owner') {
    const next = await db.one(
      'SELECT user_id FROM pack_members WHERE pack_id = $1 AND user_id <> $2 ORDER BY joined_at LIMIT 1', [pack.id, req.session.userId]);
    if (next) {
      await db.query("UPDATE pack_members SET role = 'owner' WHERE pack_id = $1 AND user_id = $2", [pack.id, next.user_id]);
      await db.query('UPDATE packs SET owner_id = $2 WHERE id = $1', [pack.id, next.user_id]);
    }
  }
  await db.query('DELETE FROM pack_members WHERE pack_id = $1 AND user_id = $2', [pack.id, req.session.userId]);
  await db.track(req.session.userId, 'pack_left', { pack_id: pack.id });
  res.json({ ok: true });
});

app.get('/api/packs/:id/leaderboard', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  const scope = ['week', 'last_week', 'all'].includes(req.query.scope) ? req.query.scope : 'week';
  res.json({ scope, leaderboard: await leaderboard(pack, scope) });
});

// ---------- goals ----------

app.post('/api/packs/:id/goals', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  if (pack.role !== 'owner') fail(403, 'Only the pack owner can add goals');
  const b = req.body || {};
  const name = String(b.name || '').trim().slice(0, 40);
  if (!name) fail(400, 'Give the goal a name');
  const int = (v, d, min, max) => Math.min(max, Math.max(min, parseInt(v, 10) || d));
  const goal = await db.one(
    `INSERT INTO goals (pack_id, name, emoji, cadence, target_per_period, max_per_day, points)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [pack.id, name, String(b.emoji || '⭐').slice(0, 8), b.cadence === 'weekly' ? 'weekly' : 'daily',
      int(b.target_per_period, 1, 1, 50), int(b.max_per_day, 1, 1, 10), int(b.points, 10, 0, 100)]);
  res.json({ goal });
});

app.patch('/api/goals/:id', requireUser, async (req, res) => {
  const goal = await db.one('SELECT * FROM goals WHERE id = $1', [req.params.id]);
  if (!goal) fail(404, 'Goal not found');
  const pack = await membership(goal.pack_id, req.session.userId);
  if (pack.role !== 'owner') fail(403, 'Only the pack owner can change goals');
  const updated = await db.one('UPDATE goals SET archived = $2 WHERE id = $1 RETURNING *', [goal.id, Boolean((req.body || {}).archived)]);
  res.json({ goal: updated });
});

// ---------- check-ins ----------

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } });

function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}

app.post('/api/checkins', requireUser, (req, res, next) => {
  upload.single('photo')(req, res, async (err) => {
    if (err) {
      await db.track(req.session.userId, 'photo_upload_failed', { error: err.code || err.message });
      return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too big (5 MB max)' : 'Upload failed, please try again' });
    }
    next();
  });
}, async (req, res) => {
  const userId = req.session.userId;
  const b = req.body || {};
  if (!req.file) fail(400, 'A proof photo is required 📸');
  const ext = sniffImage(req.file.buffer);
  if (!ext) { await db.track(userId, 'photo_upload_failed', { error: 'not_an_image' }); fail(400, "That file isn't a photo"); }
  const capturedAt = Number(b.captured_at);
  if (capturedAt && Date.now() - capturedAt > MAX_PHOTO_AGE_MIN * 60 * 1000) {
    await db.track(userId, 'photo_rejected_old', { age_min: Math.round((Date.now() - capturedAt) / 60000) });
    fail(400, `Proof has to be fresh: take a new photo (older than ${MAX_PHOTO_AGE_MIN} minutes isn't allowed)`);
  }
  const goal = await db.one('SELECT * FROM goals WHERE id = $1 AND NOT archived', [b.goal_id]);
  if (!goal) fail(404, 'Goal not found');
  const pack = await membership(goal.pack_id, userId);

  const key = `${crypto.randomUUID()}.${ext}`;
  try {
    await storage.save(key, req.file.buffer);
  } catch (err) {
    await db.track(userId, 'photo_upload_failed', { error: 'storage' });
    console.error('[storage]', err.message);
    fail(502, "Couldn't save your photo. Please try again in a moment.");
  }

  const today = await localToday(pack.timezone);
  const counts = await db.one(
    `SELECT COUNT(*) FILTER (WHERE goal_id = $3)::int AS goal_today, COUNT(*)::int AS pack_today
       FROM checkins WHERE user_id = $1 AND pack_id = $2 AND status <> 'removed'
        AND (created_at AT TIME ZONE $4)::date = $5::date`,
    [userId, pack.id, goal.id, pack.timezone, today]);
  const points = pointsForCheckin(goal, counts.goal_today);
  const duration = parseInt(b.duration_min, 10);
  let checkin = await db.one(
    `INSERT INTO checkins (goal_id, pack_id, user_id, photo_key, photo_bytes, note, duration_min, points_awarded)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [goal.id, pack.id, userId, key, req.file.size, String(b.note || '').trim().slice(0, 140) || null,
      Number.isFinite(duration) && duration > 0 ? Math.min(duration, 24 * 60) : null, points]);

  const streak = await streakFor(userId, pack.id, pack.timezone);
  const bonus = bonusForStreak(streak, counts.pack_today === 0);
  if (bonus) checkin = await db.one('UPDATE checkins SET bonus_points = $2 WHERE id = $1 RETURNING *', [checkin.id, bonus]);

  const secondsToPost = Number(b.started_at) ? Math.round((Date.now() - Number(b.started_at)) / 1000) : undefined;
  await db.track(userId, 'checkin_posted', {
    goal_id: goal.id, points, bonus, source: String(b.source || 'home').slice(0, 20),
    ...(secondsToPost !== undefined && secondsToPost >= 0 && secondsToPost < 3600 ? { seconds_to_post: secondsToPost } : {}),
  });

  // Tell friends (guardrail: at most 3 friend pushes per person per hour; the rest go to the bell only)
  const me = await db.one('SELECT display_name, avatar_kind FROM users WHERE id = $1', [userId]);
  const friends = await db.many(
    `SELECT m.user_id,
            (SELECT COUNT(*)::int FROM notifications n WHERE n.user_id = m.user_id AND n.type = 'friend_checkin'
               AND n.created_at > now() - interval '1 hour') AS recent
       FROM pack_members m WHERE m.pack_id = $1 AND m.user_id <> $2 AND NOT m.muted`, [pack.id, userId]);
  const mascot = me.avatar_kind === 'dog' ? '🐶' : '🐱';
  for (const f of friends) {
    await notify(f.user_id, 'friend_checkin', {
      title: `${me.display_name} just logged ${goal.name} ${mascot}`,
      body: `${goal.emoji} +${points + bonus} points${checkin.note ? ` · "${checkin.note}"` : ''}`,
      url: `/#/feed?pack=${pack.id}&from=friend_push`,
      push: f.recent < FRIEND_PUSH_PER_HOUR,
      email: f.recent < FRIEND_PUSH_PER_HOUR,
      checkin_id: checkin.id,
    });
  }

  res.json({ checkin, points, bonus, streak });
});

async function feedRows(packId, viewerId, beforeId, checkinId) {
  return db.many(
    `SELECT c.id, c.goal_id, c.user_id, c.note, c.duration_min, c.points_awarded, c.bonus_points, c.status, c.created_at,
            '/api/photos/' || c.id AS photo_url, u.display_name, u.avatar_kind, u.avatar_color, g.name AS goal_name, g.emoji AS goal_emoji,
            COALESCE((SELECT json_object_agg(emoji, n) FROM (SELECT emoji, COUNT(*)::int AS n FROM reactions r WHERE r.checkin_id = c.id GROUP BY emoji) x), '{}') AS reactions,
            COALESCE((SELECT json_agg(emoji) FROM reactions r WHERE r.checkin_id = c.id AND r.user_id = $2), '[]') AS my_reactions,
            (SELECT COUNT(*)::int FROM flags f WHERE f.checkin_id = c.id) AS flag_count,
            EXISTS (SELECT 1 FROM flags f WHERE f.checkin_id = c.id AND f.user_id = $2) AS i_flagged
       FROM checkins c JOIN users u ON u.id = c.user_id JOIN goals g ON g.id = c.goal_id
      WHERE c.pack_id = $1 AND c.status <> 'removed' AND ($3::int IS NULL OR c.id < $3) AND ($4::int IS NULL OR c.id = $4)
      ORDER BY c.id DESC LIMIT 20`,
    [packId, viewerId, beforeId || null, checkinId || null]);
}

app.get('/api/packs/:id/feed', requireUser, async (req, res) => {
  const pack = await membership(req.params.id, req.session.userId);
  res.json({ items: await feedRows(pack.id, req.session.userId, parseInt(req.query.before, 10) || null) });
});

async function loadCheckin(id, userId) {
  const c = await db.one('SELECT * FROM checkins WHERE id = $1', [id]);
  if (!c) fail(404, 'Check-in not found');
  const pack = await membership(c.pack_id, userId);
  return { c, pack };
}

app.post('/api/checkins/:id/react', requireUser, async (req, res) => {
  const { c } = await loadCheckin(req.params.id, req.session.userId);
  const emoji = (req.body || {}).emoji;
  if (!REACTIONS.includes(emoji)) fail(400, 'Unknown reaction');
  const del = await db.query('DELETE FROM reactions WHERE checkin_id = $1 AND user_id = $2 AND emoji = $3', [c.id, req.session.userId, emoji]);
  if (!del.rowCount) {
    await db.query('INSERT INTO reactions (checkin_id, user_id, emoji) VALUES ($1, $2, $3)', [c.id, req.session.userId, emoji]);
    await db.track(req.session.userId, 'reaction_added', { checkin_id: c.id, emoji });
  }
  const [item] = await feedRows(c.pack_id, req.session.userId, null, c.id);
  res.json({ item });
});

app.post('/api/checkins/:id/flag', requireUser, async (req, res) => {
  const { c, pack } = await loadCheckin(req.params.id, req.session.userId);
  if (c.user_id === req.session.userId) fail(400, "You can't flag your own check-in");
  if (c.status !== 'ok') fail(400, 'This check-in is already under review');
  await db.query('INSERT INTO flags (checkin_id, user_id, reason) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
    [c.id, req.session.userId, String((req.body || {}).reason || '').slice(0, 140) || null]);
  await db.track(req.session.userId, 'checkin_flagged', { checkin_id: c.id });
  const { n } = await db.one('SELECT COUNT(*)::int AS n FROM flags WHERE checkin_id = $1', [c.id]);
  if (n >= FLAGS_FOR_REVIEW) {
    await db.query("UPDATE checkins SET status = 'under_review' WHERE id = $1", [c.id]);
    await notify(c.user_id, 'checkin_flagged', {
      title: `${n} friends think your proof is sus 🤔`,
      body: 'Your points are on hold until the pack owner reviews it. You can post a clearer photo.',
      url: `/#/feed?pack=${c.pack_id}`,
    });
    if (pack.owner_id !== c.user_id) {
      await notify(pack.owner_id, 'review_needed', { title: 'A check-in needs your review 🕵️', body: 'Open the feed to clear it or remove it.', url: `/#/feed?pack=${c.pack_id}` });
    }
  }
  const [item] = await feedRows(c.pack_id, req.session.userId, null, c.id);
  res.json({ item });
});

app.post('/api/checkins/:id/resolve', requireUser, async (req, res) => {
  const { c, pack } = await loadCheckin(req.params.id, req.session.userId);
  if (pack.role !== 'owner') fail(403, 'Only the pack owner can resolve a review');
  if (c.user_id === req.session.userId) fail(400, "You can't review your own check-in. Ask another member to take over as owner.");
  const outcome = (req.body || {}).outcome === 'removed' ? 'removed' : 'cleared';
  await db.query('UPDATE checkins SET status = $2 WHERE id = $1', [c.id, outcome === 'removed' ? 'removed' : 'ok']);
  if (outcome === 'cleared') await db.query('DELETE FROM flags WHERE checkin_id = $1', [c.id]);
  await db.track(req.session.userId, 'flag_resolved', { checkin_id: c.id, outcome });
  await notify(c.user_id, 'review_result', {
    title: outcome === 'cleared' ? 'Your check-in was cleared ✅' : 'Your check-in was removed',
    body: outcome === 'cleared' ? 'Points restored. Biscuit believed in you 🐶' : 'Points removed. Fresh proof next time!',
    url: `/#/feed?pack=${c.pack_id}`,
  });
  res.json({ ok: true, outcome });
});

app.delete('/api/checkins/:id', requireUser, async (req, res) => {
  const { c } = await loadCheckin(req.params.id, req.session.userId);
  if (c.user_id !== req.session.userId) fail(403, 'You can only delete your own check-ins');
  await db.query('DELETE FROM checkins WHERE id = $1', [c.id]);
  storage.remove(c.photo_key);
  res.json({ ok: true });
});

// Photos are private: only members of the check-in's pack can load them.
app.get('/api/photos/:id', requireUser, async (req, res) => {
  const c = await db.one(
    `SELECT c.photo_key FROM checkins c JOIN pack_members m ON m.pack_id = c.pack_id AND m.user_id = $2
      WHERE c.id = $1 AND c.status <> 'removed'`, [req.params.id, req.session.userId]);
  if (!c) return res.status(404).end();
  const photo = await storage.read(c.photo_key);
  if (!photo) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400');
  res.type(photo.type).send(photo.buffer);
});

// ---------- notifications and push ----------

app.get('/api/notifications', requireUser, async (req, res) => {
  const items = await db.many('SELECT id, type, payload, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 50', [req.session.userId]);
  res.json({ items });
});

app.post('/api/notifications/read', requireUser, async (req, res) => {
  await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.session.userId]);
  res.json({ ok: true });
});

app.post('/api/push/subscribe', requireUser, async (req, res) => {
  const sub = req.body || {};
  if (!sub.endpoint || !sub.keys) fail(400, 'Invalid subscription');
  await db.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, keys) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, keys = EXCLUDED.keys`,
    [req.session.userId, sub.endpoint, sub.keys]);
  await db.track(req.session.userId, 'push_enabled');
  res.json({ ok: true });
});

app.post('/api/push/unsubscribe', requireUser, async (req, res) => {
  await db.query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [req.session.userId, (req.body || {}).endpoint]);
  await db.track(req.session.userId, 'push_disabled');
  res.json({ ok: true });
});

// Client-side product events (only a known list is accepted)
const CLIENT_EVENTS = new Set(['checkin_started', 'photo_upload_failed', 'camera_denied', 'install_prompt_shown']);
app.post('/api/events', requireUser, async (req, res) => {
  const { name, properties } = req.body || {};
  if (!CLIENT_EVENTS.has(name)) fail(400, 'Unknown event');
  await db.track(req.session.userId, name, typeof properties === 'object' && properties ? properties : {});
  res.json({ ok: true });
});

// ---------- admin ----------

app.get('/api/admin/metrics', requireUser, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!(await isAdmin(user))) fail(403, 'Admins only');
  res.json(await computeMetrics());
});

// Email diagnostics for the admin: configuration, recent failures, and a test send to yourself.
app.get('/api/admin/email', requireUser, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!(await isAdmin(user))) fail(403, 'Admins only');
  const recent = await db.many(
    `SELECT name, properties, created_at FROM events WHERE name IN ('email_sent', 'email_failed', 'email_skipped')
      ORDER BY id DESC LIMIT 10`);
  res.json({ ...mailer.status(), recent });
});

app.post('/api/admin/email/test', requireUser, async (req, res) => {
  const user = await db.one('SELECT * FROM users WHERE id = $1', [req.session.userId]);
  if (!(await isAdmin(user))) fail(403, 'Admins only');
  if (!mailer.ENABLED) return res.json({ ok: false, detail: 'Email is off: BREVO_API_KEY or EMAIL_FROM is missing in Render → Environment.' });
  const ok = await mailer.sendEmail({
    to: user.email, toName: user.display_name, subject: 'PawPact test email 🐾', heading: 'Email works! 🎉',
    body: 'If you can read this, PawPact can send sign-up codes, reminders and friend check-ins.', cta: 'Open PawPact',
    userId: user.id, kind: 'test', priority: 'high',
  });
  res.json({ ok, to: user.email, ...mailer.status().last_result });
});

// ---------- scheduled jobs (called by an external scheduler) ----------
// On hosts that sleep when idle (Render free), a free scheduler such as cron-job.org calls this
// every 5 minutes. That wakes the app, sends due reminders and keeps the database active.
app.all('/api/cron', async (req, res) => {
  // Tolerate copy-paste slips: stray spaces, and "+" in the key arriving as a space in a URL.
  const clean = (v) => String(v || '').trim().replace(/ /g, '+');
  const secret = clean(process.env.CRON_SECRET);
  const given = clean(req.get('x-cron-secret') || req.query.key);
  if (!secret || given !== secret) {
    console.warn(`[cron] rejected: key ${given ? `of length ${given.length}` : 'missing'} (expected length ${secret.length})`);
    return res.status(401).json({ error: 'Bad cron key. Copy CRON_SECRET from Render → Environment into the URL after ?key=' });
  }
  const reminders = await sendReminders();
  const winners = await announceWinners();
  res.json({ ok: true, reminders, winners, at: new Date().toISOString() });
});

// ---------- static app ----------

app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders: (res, file) => { if (file.endsWith('sw.js')) res.set('Cache-Control', 'no-cache'); },
}));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Miso knocked something off the table 🐱' });
});

async function main() {
  await db.migrate();
  await loadTimezones();
  await initSessions();
  await initPush();
  console.log(`[storage] photos go to ${await storage.init()}`);
  if (process.env.DISABLE_JOBS !== 'true') startJobs();
  app.listen(PORT, () => console.log(`🐾 PawPact listening on :${PORT}`));
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1); });
}

module.exports = { app, main };
