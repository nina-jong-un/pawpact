const db = require('./db');
const { notify } = require('./push');
const { leaderboard } = require('./packs');

const CATS = ['Miso is waiting by your desk 🐱', 'Miso is tapping the clock 🐱', 'Biscuit has your shoes ready 🐶', 'Biscuit is doing puppy eyes 🐶'];

// Daily reminder: at or after each user's reminder time (their own time zone), once per local day,
// only if they still have an unmet daily goal.
async function sendReminders() {
  let sent = 0;
  const due = await db.many(
    `SELECT id, timezone, reminder_time,
            (now() AT TIME ZONE timezone)::date AS local_date,
            EXTRACT(EPOCH FROM ((now() AT TIME ZONE timezone)::time - reminder_time)) / 60 AS late_min
       FROM users
      WHERE reminder_time IS NOT NULL
        AND (now() AT TIME ZONE timezone)::time >= reminder_time
        AND (last_reminded_on IS NULL OR last_reminded_on < (now() AT TIME ZONE timezone)::date)`
  );
  for (const u of due) {
    const unmet = await db.many(
      `SELECT g.id, g.name, g.emoji, g.pack_id, g.target_per_period,
              (SELECT COUNT(*) FROM checkins c
                WHERE c.goal_id = g.id AND c.user_id = $1 AND c.status <> 'removed'
                  AND (c.created_at AT TIME ZONE $2)::date = $3::date)::int AS done
         FROM goals g JOIN pack_members m ON m.pack_id = g.pack_id AND m.user_id = $1
        WHERE NOT g.archived AND g.cadence = 'daily'`,
      [u.id, u.timezone, u.local_date]
    );
    const todo = unmet.filter((g) => g.done < g.target_per_period);
    // Claim today's reminder atomically, so two job runs at once can't both send it.
    const claimed = await db.one(
      `UPDATE users SET last_reminded_on = $2 WHERE id = $1 AND (last_reminded_on IS NULL OR last_reminded_on < $2)
       RETURNING id`, [u.id, u.local_date]);
    if (!claimed || !todo.length) continue;
    sent += 1;
    const g = todo[0];
    const line = CATS[Math.floor(Math.random() * CATS.length)];
    await notify(u.id, 'reminder', {
      title: line,
      body: todo.length === 1 ? `You haven't logged ${g.name} ${g.emoji} today.` : `You still have ${todo.length} goals to log today, starting with ${g.name} ${g.emoji}.`,
      url: `/#/log?goal=${g.id}&from=reminder`,
    });
    await db.track(u.id, 'reminder_sent', { lateness_min: Math.max(0, Math.round(Number(u.late_min))), goal_id: g.id });
  }
  return sent;
}

// Weekly winner: once per pack per week, after Monday 00:00 in the pack's time zone.
async function announceWinners() {
  const packs = await db.many(
    `SELECT *, date_trunc('week', now() AT TIME ZONE timezone)::date AS this_monday FROM packs
      WHERE last_winner_week IS NULL OR last_winner_week < date_trunc('week', now() AT TIME ZONE timezone)::date`
  );
  let announced = 0;
  for (const p of packs) {
    const claimed = await db.one(
      `UPDATE packs SET last_winner_week = $2 WHERE id = $1 AND (last_winner_week IS NULL OR last_winner_week < $2)
       RETURNING id`, [p.id, p.this_monday]);
    if (!claimed || !p.last_winner_week) continue; // already done, or a new pack with nothing to announce yet
    const board = await leaderboard(p, 'last_week');
    const winner = board[0];
    if (!winner || winner.points === 0) continue;
    announced += 1;
    const members = await db.many('SELECT user_id FROM pack_members WHERE pack_id = $1', [p.id]);
    for (const m of members) {
      await notify(m.user_id, 'weekly_winner', {
        title: `👑 ${winner.display_name} won the week!`,
        body: `${winner.points} points in ${p.name}. Scores are reset, game on 🐾`,
        url: '/#/leaderboard',
      });
    }
  }
  return announced;
}

function startJobs() {
  const run = async () => {
    try {
      await sendReminders();
      await announceWinners();
    } catch (err) {
      console.error('[jobs]', err);
    }
  };
  setTimeout(run, 10 * 1000);
  return setInterval(run, 5 * 60 * 1000); // every 5 minutes
}

module.exports = { startJobs, sendReminders, announceWinners };
