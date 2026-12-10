const test = require('node:test');
const assert = require('node:assert');
const { streakFromDates, pointsForCheckin, bonusForStreak, weeklyTarget } = require('../src/scoring');

test('streak counts consecutive days ending today', () => {
  assert.strictEqual(streakFromDates(['2026-12-10', '2026-12-09', '2026-12-08'], '2026-12-10'), 3);
});

test('streak survives until the day ends (nothing logged yet today)', () => {
  assert.strictEqual(streakFromDates(['2026-12-09', '2026-12-08'], '2026-12-10'), 2);
});

test('a missed day resets the streak', () => {
  assert.strictEqual(streakFromDates(['2026-12-10', '2026-12-08', '2026-12-07'], '2026-12-10'), 1);
  assert.strictEqual(streakFromDates(['2026-12-08'], '2026-12-10'), 0);
});

test('streak crosses month boundaries', () => {
  assert.strictEqual(streakFromDates(['2026-12-01', '2026-11-30', '2026-11-29'], '2026-12-01'), 3);
});

test('only check-ins under the daily cap score', () => {
  const goal = { points: 10, max_per_day: 2 };
  assert.strictEqual(pointsForCheckin(goal, 0), 10);
  assert.strictEqual(pointsForCheckin(goal, 1), 10);
  assert.strictEqual(pointsForCheckin(goal, 2), 0);
});

test('streak bonus every 7 days, once per day', () => {
  assert.strictEqual(bonusForStreak(7, true), 5);
  assert.strictEqual(bonusForStreak(14, true), 5);
  assert.strictEqual(bonusForStreak(7, false), 0);
  assert.strictEqual(bonusForStreak(6, true), 0);
  assert.strictEqual(bonusForStreak(0, true), 0);
});

test('weekly target for daily and weekly goals', () => {
  assert.strictEqual(weeklyTarget({ cadence: 'daily', target_per_period: 2 }), 14);
  assert.strictEqual(weeklyTarget({ cadence: 'weekly', target_per_period: 4 }), 4);
});
