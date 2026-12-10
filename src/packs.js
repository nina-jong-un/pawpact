const db = require('./db');
const { streakFromDates, weeklyTarget } = require('./scoring');

// Start of the current week (Monday 00:00) in the pack's time zone, as a timestamptz, plus offset in weeks.
async function weekBounds(tz, weeksAgo = 0) {
  return db.one(
    `SELECT (date_trunc('week', now() AT TIME ZONE $1) - make_interval(weeks => $2)) AT TIME ZONE $1 AS start,
            (date_trunc('week', now() AT TIME ZONE $1) - make_interval(weeks => $2 - 1)) AT TIME ZONE $1 AS "end",
            (date_trunc('week', now() AT TIME ZONE $1) - make_interval(weeks => $2))::date AS monday`,
    [tz, weeksAgo]
  );
}

async function localToday(tz) {
  const row = await db.one("SELECT to_char((now() AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS d", [tz]);
  return row.d;
}

async function streakFor(userId, packId, tz) {
  const rows = await db.many(
    `SELECT DISTINCT to_char((created_at AT TIME ZONE $3)::date, 'YYYY-MM-DD') AS d
       FROM checkins WHERE user_id = $1 AND pack_id = $2 AND status = 'ok'
        AND created_at > now() - interval '400 days'`,
    [userId, packId, tz]
  );
  return streakFromDates(rows.map((r) => r.d), await localToday(tz));
}

// scope: 'week' | 'last_week' | 'all'
async function leaderboard(pack, scope = 'week') {
  let from = null;
  let to = null;
  if (scope !== 'all') {
    const b = await weekBounds(pack.timezone, scope === 'last_week' ? 1 : 0);
    from = b.start;
    to = b.end;
  }
  const members = await db.many(
    `SELECT u.id, u.display_name, u.avatar_kind, u.avatar_color,
            COALESCE(SUM(c.points_awarded + c.bonus_points) FILTER (WHERE c.status = 'ok'), 0)::int AS points,
            COUNT(c.id) FILTER (WHERE c.status = 'ok')::int AS checkins,
            MAX(c.created_at) FILTER (WHERE c.status = 'ok') AS last_checkin_at
       FROM pack_members m
       JOIN users u ON u.id = m.user_id
       LEFT JOIN checkins c ON c.user_id = u.id AND c.pack_id = m.pack_id
            AND ($2::timestamptz IS NULL OR c.created_at >= $2)
            AND ($3::timestamptz IS NULL OR c.created_at < $3)
      WHERE m.pack_id = $1
      GROUP BY u.id`,
    [pack.id, from, to]
  );

  // Completion %: scoring check-ins per goal vs the weekly target, averaged across active goals.
  const goals = await db.many('SELECT * FROM goals WHERE pack_id = $1 AND NOT archived', [pack.id]);
  const perGoal = scope === 'all' ? [] : await db.many(
    `SELECT user_id, goal_id, COUNT(*)::int AS n FROM checkins
      WHERE pack_id = $1 AND status = 'ok' AND points_awarded > 0 AND created_at >= $2 AND created_at < $3
      GROUP BY user_id, goal_id`,
    [pack.id, from, to]
  );

  for (const m of members) {
    m.streak = await streakFor(m.id, pack.id, pack.timezone);
    if (scope !== 'all' && goals.length) {
      const pct = goals.map((g) => {
        const n = perGoal.find((r) => r.user_id === m.id && r.goal_id === g.id)?.n || 0;
        return Math.min(1, n / weeklyTarget(g));
      });
      m.completion = Math.round((pct.reduce((a, b) => a + b, 0) / goals.length) * 100);
    } else {
      m.completion = null;
    }
  }
  // Tie-break: higher completion, then whoever reached the score first (earlier last check-in).
  members.sort((a, b) => b.points - a.points
    || (b.completion || 0) - (a.completion || 0)
    || (new Date(a.last_checkin_at || 8.64e15) - new Date(b.last_checkin_at || 8.64e15)));
  members.forEach((m, i) => { m.rank = i + 1; });
  return members;
}

module.exports = { weekBounds, localToday, streakFor, leaderboard };
