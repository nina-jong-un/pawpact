// Scoring rules from the PRD:
// - points per check-in come from the goal; only the first max_per_day check-ins of a day score
// - streak = consecutive local days (pack time zone) with at least one verified check-in in the pack
// - +5 bonus every time the streak reaches a multiple of 7
// - weeks run Monday 00:00 to Sunday 23:59 in the pack time zone

const STREAK_BONUS = 5;
const STREAK_BONUS_EVERY = 7;

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

// dates: array of 'YYYY-MM-DD' strings (distinct days with check-ins), today: 'YYYY-MM-DD'
function streakFromDates(dates, today) {
  const set = new Set(dates);
  const cursor = new Date(today + 'T00:00:00Z');
  if (!set.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1); // streak survives until today ends
  let streak = 0;
  while (set.has(isoDate(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

function pointsForCheckin(goal, countToday) {
  return countToday < goal.max_per_day ? goal.points : 0;
}

function bonusForStreak(streak, firstOfDay) {
  return firstOfDay && streak > 0 && streak % STREAK_BONUS_EVERY === 0 ? STREAK_BONUS : 0;
}

// How many scoring check-ins make 100% for a goal in one week
function weeklyTarget(goal) {
  return goal.cadence === 'daily' ? goal.target_per_period * 7 : goal.target_per_period;
}

module.exports = { streakFromDates, pointsForCheckin, bonusForStreak, weeklyTarget, STREAK_BONUS };
