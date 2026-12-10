const webpush = require('web-push');
const db = require('./db');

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
async function notify(userId, type, { title, body, url = "/", push = true, ...extra }) {
  await db.query('INSERT INTO notifications (user_id, type, payload) VALUES ($1, $2, $3)', [userId, type, { title, body, url, ...extra }]);
  await db.track(userId, 'notification_sent', { type });
  if (push) sendPush(userId, { title, body, url, type }).catch((e) => console.error('[push]', e.message));
}

module.exports = { initPush, getPublicKey, notify };
