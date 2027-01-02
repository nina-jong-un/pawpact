// Email through Brevo's HTTPS API (free: 300 emails a day). Render's free plan blocks SMTP ports,
// so an HTTP email API is the way to send mail from there.
// Needs BREVO_API_KEY and EMAIL_FROM (a sender address verified in Brevo). Without them, emails are
// only logged, which keeps local development working.
const db = require('./db');

const API_KEY = process.env.BREVO_API_KEY || '';
const FROM = process.env.EMAIL_FROM || '';
const FROM_NAME = process.env.EMAIL_FROM_NAME || 'PawPact';
const DAILY_CAP = Number(process.env.EMAIL_DAILY_CAP) || 280; // stay under Brevo's free 300/day
const ENABLED = Boolean(API_KEY && FROM);
let lastResult = null;

function status() {
  return { enabled: ENABLED, has_api_key: Boolean(API_KEY), from: FROM || null, last_result: lastResult };
}

function appUrl(path = '/') {
  const base = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  return base + path;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout({ heading, body, cta, ctaUrl, big }) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#fff8ee;font-family:'Nunito',ui-rounded,'Segoe UI',Arial,sans-serif;color:#4b3832">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff8ee;padding:24px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border-radius:22px;padding:28px 24px;box-shadow:0 6px 0 rgba(75,56,50,.06)">
      <tr><td style="font-size:20px;font-weight:900;padding-bottom:6px">🐾 PawPact</td></tr>
      <tr><td style="font-size:22px;font-weight:900;padding:8px 0 10px">${esc(heading)}</td></tr>
      ${big ? `<tr><td style="padding:6px 0 14px"><div style="display:inline-block;font-size:34px;font-weight:900;letter-spacing:8px;background:#fff1ec;border-radius:16px;padding:14px 20px">${esc(big)}</div></td></tr>` : ''}
      <tr><td style="font-size:16px;line-height:1.55;color:#6f5a50">${body}</td></tr>
      ${cta ? `<tr><td style="padding-top:20px"><a href="${esc(ctaUrl)}" style="display:inline-block;background:#ff8a73;color:#fff;font-weight:900;text-decoration:none;border-radius:14px;padding:13px 20px">${esc(cta)}</a></td></tr>` : ''}
      <tr><td style="padding-top:24px;font-size:12px;color:#a8958b">You get this because you use PawPact. <a href="${esc(appUrl('/#/me'))}" style="color:#a8958b">Change email settings</a>.</td></tr>
    </table></td></tr></table></body></html>`;
}

async function sentToday() {
  const r = await db.one("SELECT COUNT(*)::int AS c FROM events WHERE name = 'email_sent' AND created_at > now() - interval '24 hours'");
  return r.c;
}

// priority: 'high' (verification codes, always try) or 'normal' (skipped near the daily cap)
async function sendEmail({ to, toName, subject, heading, body, cta, ctaPath = '/', big, text, userId, kind, priority = 'normal' }) {
  if (priority !== 'high' && (await sentToday()) >= DAILY_CAP) {
    await db.track(userId, 'email_skipped', { kind, reason: 'daily_cap' });
    return false;
  }
  const html = layout({ heading, body, cta, ctaUrl: appUrl(ctaPath), big });
  if (!ENABLED) {
    console.log(`[email:dev] to=${to} subject="${subject}"${big ? ` code=${big}` : ''}`);
    await db.track(userId, 'email_sent', { kind, dev: true });
    return true;
  }
  try {
    const r = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: FROM, name: FROM_NAME },
        to: [{ email: to, ...(toName ? { name: toName } : {}) }],
        subject,
        htmlContent: html,
        textContent: text || `${heading}\n\n${String(body).replace(/<[^>]+>/g, '')}${big ? `\n\nCode: ${big}` : ''}\n\n${appUrl(ctaPath)}`,
      }),
    });
    if (!r.ok) {
      const detail = (await r.text()).slice(0, 300);
      console.error(`[email] Brevo refused (${r.status}): ${detail}`);
      await db.track(userId, 'email_failed', { kind, status: r.status, detail });
      lastResult = { ok: false, status: r.status, detail, at: new Date().toISOString() };
      return false;
    }
    await db.track(userId, 'email_sent', { kind });
    lastResult = { ok: true, status: r.status, at: new Date().toISOString() };
    return true;
  } catch (err) {
    console.error('[email] send failed', err.message);
    await db.track(userId, 'email_failed', { kind, error: err.message, detail: err.message });
    lastResult = { ok: false, detail: err.message, at: new Date().toISOString() };
    return false;
  }
}

module.exports = { sendEmail, ENABLED, appUrl, esc, status };
