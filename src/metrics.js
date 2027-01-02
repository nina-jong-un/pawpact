const db = require('./db');
const { leaderboard } = require('./packs');

// Rolling request timings for the p95 latency guardrail (kept in memory, last 2,000 requests).
const timings = [];
function latencyMiddleware(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    timings.push(Number(process.hrtime.bigint() - start) / 1e6);
    if (timings.length > 2000) timings.shift();
  });
  next();
}
function p95() {
  if (!timings.length) return null;
  const s = [...timings].sort((a, b) => a - b);
  return Math.round(s[Math.floor(s.length * 0.95)] || s[s.length - 1]);
}


const n = (v) => (v === null || v === undefined ? null : Number(v));
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

// higherIsBad guardrails: status red when value > threshold, amber when > 80% of it.
function guard(value, threshold) {
  if (value === null || Number.isNaN(value)) return 'nodata';
  if (value > threshold) return 'red';
  if (value > threshold * 0.8) return 'amber';
  return 'green';
}
// success metrics: green when value >= target, amber when >= 70% of it.
function target(value, goal) {
  if (value === null || Number.isNaN(value)) return 'nodata';
  if (value >= goal) return 'green';
  if (value >= goal * 0.7) return 'amber';
  return 'red';
}

async function computeMetrics() {
  const W = "now() - interval '7 days'";
  const members = n((await db.one('SELECT COUNT(DISTINCT user_id) AS c FROM pack_members')).c);
  const active = n((await db.one(`SELECT COUNT(DISTINCT e.user_id) AS c FROM events e WHERE e.created_at > ${W}
      AND EXISTS (SELECT 1 FROM pack_members m WHERE m.user_id = e.user_id)`)).c);
  const okCheckins = n((await db.one(`SELECT COUNT(*) AS c FROM checkins WHERE status = 'ok' AND created_at > ${W}`)).c);
  const allCheckins = n((await db.one(`SELECT COUNT(*) AS c FROM checkins WHERE created_at > ${W}`)).c);

  const act = await db.one(
    `SELECT COUNT(*) FILTER (WHERE first_at IS NOT NULL AND first_at <= u.created_at + interval '24 hours') AS activated,
            COUNT(*) AS total,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM first_at - u.created_at) / 60) AS median_min
       FROM users u
       LEFT JOIN LATERAL (SELECT MIN(created_at) AS first_at FROM checkins c WHERE c.user_id = u.id) f ON true
      WHERE u.created_at < now() - interval '24 hours' OR f.first_at IS NOT NULL`
  );

  const days4 = n((await db.one(
    `SELECT COUNT(*) AS c FROM (
       SELECT user_id FROM checkins WHERE status = 'ok' AND created_at > ${W}
        GROUP BY user_id HAVING COUNT(DISTINCT created_at::date) >= 4) x`
  )).c);

  const reminder = await db.one(
    `SELECT COUNT(*) AS sent,
            COUNT(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM checkins c WHERE c.user_id = e.user_id
                 AND c.created_at BETWEEN e.created_at AND e.created_at + interval '2 hours')) AS converted,
            percentile_cont(0.95) WITHIN GROUP (ORDER BY (e.properties->>'lateness_min')::numeric) AS p95_late
       FROM events e WHERE e.name = 'reminder_sent' AND e.created_at > ${W}`
  );

  const opens = await db.one(
    `SELECT COUNT(*) FILTER (WHERE name = 'app_opened') AS opens,
            COUNT(*) FILTER (WHERE name = 'app_opened' AND properties->>'source' = 'friend_push') AS friend_opens
       FROM events WHERE created_at > ${W}`
  );

  const reactions = n((await db.one(
    `SELECT COUNT(*) AS c FROM reactions r JOIN checkins c ON c.id = r.checkin_id
      WHERE c.created_at > ${W} AND r.user_id <> c.user_id`
  )).c);

  // Goal completion and streaks from each pack's leaderboard
  const packs = await db.many('SELECT * FROM packs');
  const completions = [];
  const streaks = [];
  let activePacks = 0;
  for (const p of packs) {
    const board = await leaderboard(p, 'week');
    board.forEach((m) => {
      if (m.completion !== null) completions.push(m.completion);
      streaks.push(m.streak);
    });
    if (board.filter((m) => m.checkins > 0).length >= 3) activePacks += 1;
  }
  const median = (arr) => {
    if (!arr.length) return null;
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };

  const muted = n((await db.one(
    `SELECT COUNT(DISTINCT user_id) AS c FROM events WHERE name IN ('pack_muted', 'push_disabled') AND created_at > ${W}`
  )).c);
  const notifs = n((await db.one(`SELECT COUNT(*) AS c FROM notifications WHERE created_at > ${W}`)).c);

  const flagged = n((await db.one(
    `SELECT COUNT(DISTINCT (e.properties->>'checkin_id')) AS c FROM events e
      JOIN checkins c ON c.id = (e.properties->>'checkin_id')::int
     WHERE e.name = 'checkin_flagged' AND c.created_at > ${W}`
  )).c);
  const resolved = await db.one(
    `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE properties->>'outcome' = 'cleared') AS cleared
       FROM events WHERE name = 'flag_resolved' AND created_at > now() - interval '30 days'`
  );
  const uploads = await db.one(
    `SELECT COUNT(*) FILTER (WHERE name = 'photo_upload_failed') AS failed,
            COUNT(*) FILTER (WHERE name = 'checkin_posted') AS posted,
            percentile_cont(0.75) WITHIN GROUP (ORDER BY (properties->>'seconds_to_post')::numeric)
              FILTER (WHERE name = 'checkin_posted' AND properties ? 'seconds_to_post') AS p75_post
       FROM events WHERE created_at > ${W} AND name IN ('photo_upload_failed', 'checkin_posted')`
  );
  const mail = await db.one(
    `SELECT COUNT(*) FILTER (WHERE name = 'signup_completed') AS signups,
            COUNT(*) FILTER (WHERE name = 'email_verified') AS verified,
            COUNT(*) FILTER (WHERE name = 'email_sent') AS sent,
            COUNT(*) FILTER (WHERE name = 'email_failed') AS failed
       FROM events WHERE created_at > ${W}`
  );
  const left = n((await db.one(`SELECT COUNT(*) AS c FROM events WHERE name = 'pack_left' AND created_at > ${W}`)).c);

  const northStar = active ? Math.round((okCheckins / active) * 10) / 10 : null;
  const storageMb = n((await db.one('SELECT COALESCE(SUM(photo_bytes), 0) AS b FROM checkins')).b) / 1e6;

  const success = [
    { area: 'North star', name: 'Verified check-ins per active member (7 days)', value: northStar, unit: '', target: '≥ 5', status: target(northStar, 5) },
    { area: 'Activation', name: 'Day-1 activation', value: pct(n(act.activated), n(act.total)), unit: '%', target: '≥ 70%', status: target(pct(n(act.activated), n(act.total)), 70) },
    { area: 'Activation', name: 'Median minutes to first check-in', value: act.median_min === null ? null : Math.round(n(act.median_min)), unit: ' min', target: '< 10 min', status: act.median_min === null ? 'nodata' : guard(n(act.median_min), 10) },
    { area: 'Engagement', name: 'Goal completion rate (this week)', value: completions.length ? Math.round(completions.reduce((a, b) => a + b, 0) / completions.length) : null, unit: '%', target: '≥ 60%', status: target(completions.length ? completions.reduce((a, b) => a + b, 0) / completions.length : null, 60) },
    { area: 'Retention', name: 'Members logging 4+ days in the last 7', value: pct(days4, members), unit: '%', target: '≥ 50%', status: target(pct(days4, members), 50) },
    { area: 'Retention', name: 'Median current streak', value: median(streaks), unit: ' days', target: '≥ 5 days', status: target(median(streaks), 5) },
    { area: 'Reminders', name: 'Reminder conversion (check-in within 2h)', value: pct(n(reminder.converted), n(reminder.sent)), unit: '%', target: '≥ 30%', status: target(pct(n(reminder.converted), n(reminder.sent)), 30) },
    { area: 'Social', name: 'App opens from a friend notification', value: pct(n(opens.friend_opens), n(opens.opens)), unit: '%', target: '≥ 25%', status: target(pct(n(opens.friend_opens), n(opens.opens)), 25) },
    { area: 'Social', name: 'Reactions per check-in', value: allCheckins ? Math.round((reactions / allCheckins) * 10) / 10 : null, unit: '', target: '≥ 1.5', status: target(allCheckins ? reactions / allCheckins : null, 1.5) },
    { area: 'Activation', name: 'Sign-ups that verified their email (7 days)', value: pct(n(mail.verified), n(mail.signups)), unit: '%', target: '≥ 85%', status: target(pct(n(mail.verified), n(mail.signups)), 85) },
    { area: 'Pack health', name: 'Packs with 3+ members logging this week', value: pct(activePacks, packs.length), unit: '%', target: '100%', status: target(pct(activePacks, packs.length), 100) },
  ];

  const guardrails = [
    { name: 'Members who muted a pack or turned off push (7 days)', value: pct(muted, members), unit: '%', threshold: '> 15%', status: guard(pct(muted, members), 15) },
    { name: 'Notifications per member per day', value: members ? Math.round((notifs / members / 7) * 10) / 10 : null, unit: '', threshold: '> 8', status: guard(members ? notifs / members / 7 : null, 8) },
    { name: 'Check-ins flagged as sus', value: pct(flagged, allCheckins), unit: '%', threshold: '> 5%', status: guard(pct(flagged, allCheckins), 5) },
    { name: 'Wrongful flags (reviews cleared, 30 days)', value: pct(n(resolved.cleared), n(resolved.total)), unit: '%', threshold: '> 50%', status: guard(pct(n(resolved.cleared), n(resolved.total)), 50) },
    { name: 'Proof upload failure rate', value: pct(n(uploads.failed), n(uploads.failed) + n(uploads.posted)), unit: '%', threshold: '> 2%', status: guard(pct(n(uploads.failed), n(uploads.failed) + n(uploads.posted)), 2) },
    { name: 'Time to log a check-in (p75)', value: uploads.p75_post === null ? null : Math.round(n(uploads.p75_post)), unit: ' s', threshold: '> 45 s', status: guard(uploads.p75_post === null ? null : n(uploads.p75_post), 45) },
    { name: 'API latency (p95, since last restart)', value: p95(), unit: ' ms', threshold: '> 800 ms', status: guard(p95(), 800) },
    { name: 'Reminder lateness (p95)', value: reminder.p95_late === null ? null : Math.round(n(reminder.p95_late)), unit: ' min', threshold: '> 20 min', status: guard(reminder.p95_late === null ? null : n(reminder.p95_late), 20) },
    { name: 'Email send failures (7 days)', value: pct(n(mail.failed), n(mail.failed) + n(mail.sent)), unit: '%', threshold: '> 5%', status: guard(pct(n(mail.failed), n(mail.failed) + n(mail.sent)), 5) },
    { name: 'Emails sent per member per day', value: members ? Math.round((n(mail.sent) / members / 7) * 10) / 10 : null, unit: '', threshold: '> 6', status: guard(members ? n(mail.sent) / members / 7 : null, 6) },
    { name: 'Members who left a pack (7 days)', value: pct(left, members), unit: '%', threshold: '> 5%', status: guard(pct(left, members), 5) },
    { name: 'Photo storage per member', value: members ? Math.round((storageMb / members) * 10) / 10 : null, unit: ' MB', threshold: '> 30 MB', status: guard(members ? storageMb / members : null, 30) },
    { name: 'Privacy incidents', value: null, unit: '', threshold: '> 0', status: 'manual', note: 'Photos are only served to pack members; track incidents by hand' },
    { name: 'Hosting cost', value: null, unit: '', threshold: '> $0 / month', status: 'manual', note: 'Check the usage pages of your host and Supabase' },
  ];

  return {
    generated_at: new Date().toISOString(),
    totals: { members, active_7d: active, checkins_7d: allCheckins, packs: packs.length, storage_mb: Math.round(storageMb * 10) / 10 },
    success,
    guardrails,
  };
}

module.exports = { computeMetrics, latencyMiddleware };
