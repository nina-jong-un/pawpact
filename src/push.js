const webpush = require('web-push');
const db = require('./db');
const { sendEmail, esc } = require('./email');

let publicKey = null;

// Uses VAPID keys from env if set; otherwise generates a pair once and keeps it in the database,
// so push subscriptions survive restarts without any manual setup.
async function initPush() {
  let pub = process.env.VAPID_PUBLIC_KEY;
  let priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) {
    const row = await db.one("SELECT value FROM app_settings WHERE key = 'vapid'");
    if (row) {
      ({ publicKey: pub, privateKey: priv } = JSON.parse(row.value));
    } else {
      const keys = webpush.generateVAPIDKeys();
      await db.query("INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify(keys)]);
      const saved = await db.one("SELECT value FROM app_settings WHERE key = 'vapid'");
      ({ publicKey: pub, privateKey: priv } = JSON.parse(saved.value));
    }
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@pawpact.app', pub, priv);
  publicKey = pub;
}

function getPublicKey() {
  return publicKey;
}

async function sendPush(userId, payload) {
  const subs = await db.many('SELECT id, endpoint, keys FROM push_subscriptions WHERE user_id = $1', [userId]);
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 60 * 60 * 6 });
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) {
        await db.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]); // subscription expired
      } else {
        console.error('[push] send failed', err.statusCode || err.message);
      }
    }
  }));
}

// Creates an in-app notification (the bell) and sends a push if the user has subscribed.
// Which notification types can also go out by email, and the user setting that controls each.
const EMAIL_TYPES = {
  friend_checkin: { setting: 'email_friends', cta: 'Cheer them on' },
  reminder: { setting: 'email_reminders', cta: 'Log it now' },
  weekly_winner: { setting: 'email_friends', cta: 'See the leaderboard' },
  checkin_flagged: { setting: null, cta: 'Open the feed' },
};

// Creates an in-app notification (the bell), sends a push if the user has subscribed,
// and sends an email for the types above if the user's settings allow it.
async function notify(userId, type, { title, body, url = "/", push = true, email = true, ...extra }) {
  await db.query('INSERT INTO notifications (user_id, type, payload) VALUES ($1, $2, $3)', [userId, type, { title, body, url, ...extra }]);
  await db.track(userId, 'notification_sent', { type });
  if (push) sendPush(userId, { title, body, url, type }).catch((e) => console.error('[push]', e.message));
  const rule = EMAIL_TYPES[type];
  if (email && rule) {
    const u = await db.one('SELECT email, display_name, email_verified, email_friends, email_reminders FROM users WHERE id = $1', [userId]);
    if (u && u.email_verified && (!rule.setting || u[rule.setting])) {
      sendEmail({
        to: u.email, toName: u.display_name, subject: title, heading: title, body: esc(body),
        cta: rule.cta, ctaPath: url, userId, kind: type,
      }).catch((e) => console.error('[email]', e.message));
    }
  }
}

module.exports = { initPush, getPublicKey, notify };
