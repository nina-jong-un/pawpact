// In-browser fake API for the clickable prototype. Same routes and response shapes as src/server.js,
// with sample data and nothing saved. Only loaded when window.PAWPACT_DEMO is true.
(function () {
  const DAY = 86400000;
  const now = Date.now();
  const POINTS = { 1: 10, 2: 15, 3: 10 };

  function samplePhoto(emoji, user, variant = 0) {
    const bgs = [['#ffe1d3', '#ffc7b0'], ['#dff3ea', '#b9e4d0'], ['#fff1c9', '#ffe08f'], ['#ebe3fb', '#d3c4f5'], ['#e0effb', '#bcdcf4']];
    const [a, b] = bgs[variant % bgs.length];
    const skin = ['#f3c7a6', '#d9a47f', '#a8735a', '#e8b896'][variant % 4];
    const shirt = ['#ff8a73', '#5fb894', '#86bbe2', '#ad97e6', '#e8be55'][(variant + 2) % 5];
    const prop = emoji === '📚' || emoji === '📖'
      ? `<rect x="40" y="300" width="320" height="22" rx="6" fill="#b88a68"/><rect x="150" y="262" width="110" height="40" rx="4" fill="#fff" stroke="#4b3832" stroke-width="3"/><path d="M205 262 v40" stroke="#4b3832" stroke-width="3"/><circle cx="320" cy="250" r="26" fill="#fff8d0"/><path d="M310 285 l10 -35 l10 35" fill="#4b3832"/>`
      : emoji === '🏃'
        ? `<path d="M0 330 Q200 300 400 330 V400 H0 Z" fill="#9fd3b6"/><circle cx="330" cy="70" r="30" fill="#ffe08f"/>`
        : `<rect x="40" y="190" width="40" height="120" rx="8" fill="#4b3832"/><rect x="320" y="190" width="40" height="120" rx="8" fill="#4b3832"/><rect x="60" y="240" width="280" height="14" rx="7" fill="#8f776b"/>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <rect width="400" height="500" fill="url(#g)"/>${prop}
      <circle cx="200" cy="170" r="58" fill="${skin}"/><path d="M142 160 q58 -70 116 0 q-10 -60 -58 -62 q-48 2 -58 62z" fill="#4b3832"/>
      <circle cx="180" cy="175" r="5" fill="#4b3832"/><circle cx="220" cy="175" r="5" fill="#4b3832"/><path d="M185 198 q15 12 30 0" fill="none" stroke="#4b3832" stroke-width="4" stroke-linecap="round"/>
      <path d="M110 500 q0 -170 90 -170 q90 0 90 170z" fill="${shirt}"/>
      <text x="370" y="470" font-size="54" text-anchor="end">${emoji}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  const users = [
    { id: 1, display_name: 'You', email: 'you@example.com', avatar_kind: 'cat', avatar_color: 'peach', timezone: 'Asia/Kolkata', reminder_time: '20:00', email_verified: true, email_friends: true, email_reminders: true },
    { id: 2, display_name: 'Rohan', avatar_kind: 'dog', avatar_color: 'cocoa' },
    { id: 3, display_name: 'Meera', avatar_kind: 'cat', avatar_color: 'lilac' },
    { id: 4, display_name: 'Kabir', avatar_kind: 'dog', avatar_color: 'butter' },
    { id: 5, display_name: 'Aanya', avatar_kind: 'cat', avatar_color: 'mint' },
  ];
  const packs = [{ id: 1, name: 'Exam Season Squad', invite_code: 'PAW123', timezone: 'Asia/Kolkata', owner_id: 1, muted: false }];
  const goals = [
    { id: 1, pack_id: 1, name: 'Study', emoji: '📚', cadence: 'daily', target_per_period: 2, max_per_day: 3, points: 10, archived: false },
    { id: 2, pack_id: 1, name: 'Gym or cardio', emoji: '🏋️', cadence: 'weekly', target_per_period: 4, max_per_day: 1, points: 15, archived: false },
    { id: 3, pack_id: 1, name: 'Run', emoji: '🏃', cadence: 'weekly', target_per_period: 3, max_per_day: 1, points: 15, archived: false },
  ];
  POINTS[3] = 15;
  const notes = ['deep work, no phone 📵', 'leg day 🦵', 'chapter 4 done', '5k before class', 'library grind', 'pomodoro x4 🍅', 'push day 💪', 'flashcards', '', ''];
  let checkins = [];
  let nextId = 1;
  // [userId, goalId, daysAgo, hour]
  const seed = [
    [2, 2, 0, 7], [3, 1, 0, 9], [4, 1, 0, 10], [5, 3, 0, 6.5], [2, 1, 0, 11], [3, 1, 0, 13],
    [2, 1, 1, 18], [3, 2, 1, 19], [4, 2, 1, 7], [5, 1, 1, 15], [1, 1, 1, 16], [2, 2, 1, 8],
    [2, 1, 2, 10], [3, 1, 2, 11], [5, 1, 2, 20], [4, 1, 2, 21], [1, 1, 2, 15], [1, 2, 2, 18],
    [2, 1, 3, 9], [3, 1, 3, 9], [5, 2, 3, 7], [1, 1, 3, 17], [2, 3, 3, 6], [3, 1, 4, 10], [2, 1, 4, 12], [1, 1, 4, 14],
    [2, 1, 5, 9], [3, 1, 5, 9], [2, 2, 5, 18], [1, 1, 5, 20], [2, 1, 6, 9], [3, 1, 6, 9], [5, 1, 6, 9],
  ];
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  seed.forEach(([u, g, d, h], i) => {
    const goal = goals.find((x) => x.id === g);
    let t = midnight.getTime() - d * DAY + h * 3600000;
    if (t > now) t = now - (i + 1) * 9 * 60000;
    checkins.push({
      id: nextId++, goal_id: g, pack_id: 1, user_id: u, note: notes[i % notes.length] || null, duration_min: [30, 45, 60, 90][i % 4],
      points_awarded: goal.points, bonus_points: 0, status: 'ok', created_at: new Date(t).toISOString(),
      photo_url: samplePhoto(goal.emoji, null, i), reactions: {}, reactors: [], flags: [],
    });
  });
  checkins.sort((a, b) => a.id - b.id);
  // a few reactions and one check-in under review
  const react = (cid, uid, e) => { const c = checkins.find((x) => x.id === cid); c.reactors.push([uid, e]); };
  react(1, 3, '🔥'); react(1, 4, '💪'); react(1, 1, '🔥'); react(2, 2, '👏'); react(3, 5, '😹'); react(4, 2, '🔥'); react(5, 3, '🐶');
  const sus = checkins.find((c) => c.id === 9);
  sus.flags = [2, 3]; sus.status = 'under_review';

  let loggedIn = false;
  let verified = false;
  let notifications = [
    { id: 3, type: 'friend_checkin', payload: { title: 'Rohan just logged Gym or cardio 🐶', body: '🏋️ +15 points · "leg day 🦵"', url: '/#/feed?pack=1' }, read_at: null, created_at: new Date(now - 25 * 60000).toISOString() },
    { id: 2, type: 'review_needed', payload: { title: 'A check-in needs your review 🕵️', body: 'Open the feed to clear it or remove it.', url: '/#/feed?pack=1' }, read_at: null, created_at: new Date(now - 3 * 3600000).toISOString() },
    { id: 1, type: 'weekly_winner', payload: { title: '👑 Rohan won the week!', body: '215 points in Exam Season Squad. Scores are reset, game on 🐾', url: '/#/leaderboard' }, read_at: new Date(now - DAY).toISOString(), created_at: new Date(now - 3 * DAY).toISOString() },
  ];

  const me = () => users[0];
  const pack = () => packs[0];
  const localDate = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const weekStart = (weeksAgo = 0) => { const d = new Date(midnight); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day - 7 * weeksAgo); return d.getTime(); };
  function streak(uid) {
    const days = new Set(checkins.filter((c) => c.user_id === uid && c.status === 'ok').map((c) => localDate(c.created_at)));
    const d = new Date(midnight);
    if (!days.has(localDate(d))) d.setDate(d.getDate() - 1);
    let n = 0;
    while (days.has(localDate(d))) { n += 1; d.setDate(d.getDate() - 1); }
    return n;
  }
  function board(scope) {
    const from = scope === 'all' ? 0 : weekStart(scope === 'last_week' ? 1 : 0);
    const to = scope === 'last_week' ? weekStart(0) : Infinity;
    const active = goals.filter((g) => !g.archived);
    const rows = users.map((u) => {
      const mine = checkins.filter((c) => c.user_id === u.id && c.status === 'ok' && +new Date(c.created_at) >= from && +new Date(c.created_at) < to);
      const pts = mine.reduce((s, c) => s + c.points_awarded + c.bonus_points, 0) + (scope === 'all' ? [0, 310, 260, 180, 240, 120][u.id] : 0);
      const completion = scope === 'all' ? null : Math.round(active.reduce((s, g) => {
        const n = mine.filter((c) => c.goal_id === g.id && c.points_awarded > 0).length;
        return s + Math.min(1, n / (g.cadence === 'daily' ? g.target_per_period * 7 : g.target_per_period));
      }, 0) / active.length * 100);
      return { ...pub(u), points: pts, checkins: mine.length, streak: streak(u.id), completion, last: Math.max(0, ...mine.map((c) => +new Date(c.created_at))) };
    });
    rows.sort((a, b) => b.points - a.points || (b.completion || 0) - (a.completion || 0) || a.last - b.last);
    rows.forEach((r, i) => { r.rank = i + 1; });
    return rows;
  }
  const pub = (u) => ({ id: u.id, display_name: u.display_name, avatar_kind: u.avatar_kind, avatar_color: u.avatar_color });
  function feedItem(c) {
    const u = users.find((x) => x.id === c.user_id);
    const g = goals.find((x) => x.id === c.goal_id);
    const reactions = {};
    c.reactors.forEach(([, e]) => { reactions[e] = (reactions[e] || 0) + 1; });
    return {
      id: c.id, goal_id: c.goal_id, user_id: c.user_id, note: c.note, duration_min: c.duration_min, points_awarded: c.points_awarded,
      bonus_points: c.bonus_points, status: c.status, created_at: c.created_at, photo_url: c.photo_url,
      display_name: u.display_name, avatar_kind: u.avatar_kind, avatar_color: u.avatar_color, goal_name: g.name, goal_emoji: g.emoji,
      reactions, my_reactions: c.reactors.filter(([uid]) => uid === 1).map(([, e]) => e), flag_count: c.flags.length, i_flagged: c.flags.includes(1),
    };
  }
  function err(status, message) { const e = new Error(message); e.status = status; throw e; }
  const todayCount = (gid) => checkins.filter((c) => c.user_id === 1 && c.goal_id === gid && c.status !== 'removed' && localDate(c.created_at) === localDate(now)).length;

  const routes = [
    ['GET', /^\/api\/me/, () => {
      if (!loggedIn) err(401, 'Please log in');
      return { user: me(), packs: verified ? packs.map((p) => ({ ...p, role: 'owner' })) : [], unread: notifications.filter((n) => !n.read_at).length, is_admin: true, vapid_public_key: 'demo', needs_verification: !verified, email_enabled: true };
    }],
    ['POST', /^\/api\/auth\/(signup|login)$/, (m, body) => {
      if (body && body.display_name) me().display_name = body.display_name.slice(0, 30);
      if (body && body.avatar_kind) { me().avatar_kind = body.avatar_kind; me().avatar_color = body.avatar_color; }
      if (body && body.email) me().email = body.email;
      loggedIn = true;
      return { user: me(), joined_pack_id: 1, needs_verification: !verified };
    }],
    ['POST', /^\/api\/auth\/verify$/, (m, b) => {
      if (!/^\d{6}$/.test(String(b.code || '').trim())) err(400, 'Enter the 6-digit code from the email');
      verified = true; return { user: me(), joined_pack_id: 1 };
    }],
    ['POST', /^\/api\/auth\/resend$/, () => ({ ok: true })],
    ['POST', /^\/api\/auth\/logout$/, () => { loggedIn = false; return { ok: true }; }],
    ['GET', /^\/api\/invite\//, () => ({ name: pack().name, members: users.length })],
    ['PATCH', /^\/api\/me$/, (m, b) => {
      const u = me();
      ['display_name', 'avatar_kind', 'avatar_color', 'timezone'].forEach((k) => { if (b[k]) u[k] = b[k]; });
      ['email_friends', 'email_reminders'].forEach((k) => { if (typeof b[k] === 'boolean') u[k] = b[k]; });
      if (b.reminder_time !== undefined) u.reminder_time = b.reminder_time;
      return { user: u };
    }],
    ['POST', /^\/api\/packs$/, (m, b) => { pack().name = b.name || pack().name; return { pack: pack() }; }],
    ['POST', /^\/api\/packs\/join$/, () => ({ pack: pack() })],
    ['GET', /^\/api\/packs\/\d+\/leaderboard/, (m, b, url) => ({ leaderboard: board(new URLSearchParams(url.split('?')[1]).get('scope') || 'week') })],
    ['GET', /^\/api\/packs\/\d+\/feed/, (m, b, url) => {
      const before = Number(new URLSearchParams(url.split('?')[1] || '').get('before')) || Infinity;
      const items = checkins.filter((c) => c.status !== 'removed' && c.id < before).sort((a, x) => x.id - a.id).slice(0, 20).map(feedItem);
      return { items };
    }],
    ['PATCH', /^\/api\/packs\/\d+\/mute$/, (m, b) => { pack().muted = b.muted; return { muted: b.muted }; }],
    ['POST', /^\/api\/packs\/\d+\/leave$/, () => err(400, 'Leaving is turned off in the prototype 🐾')],
    ['POST', /^\/api\/packs\/\d+\/goals$/, (m, b) => {
      const g = { id: goals.length + 1, pack_id: 1, name: b.name, emoji: b.emoji || '⭐', cadence: b.cadence, target_per_period: +b.target_per_period || 1, max_per_day: +b.max_per_day || 1, points: +b.points || 10, archived: false };
      goals.push(g); return { goal: g };
    }],
    ['PATCH', /^\/api\/goals\/\d+$/, (m, b, url) => { const g = goals.find((x) => x.id === +url.split('/')[3]); g.archived = b.archived; return { goal: g }; }],
    ['GET', /^\/api\/packs\/\d+$/, () => {
      const lb = board('week');
      const ws = weekStart(0);
      return {
        pack: { ...pack(), role: 'owner' },
        goals: goals.filter((g) => !g.archived).map((g) => ({
          ...g, my_today: todayCount(g.id),
          my_week: checkins.filter((c) => c.user_id === 1 && c.goal_id === g.id && c.status !== 'removed' && +new Date(c.created_at) >= ws).length,
        })),
        me: lb.find((r) => r.id === 1), leaderboard: lb,
      };
    }],
    ['POST', /^\/api\/checkins$/, (m, fd) => {
      const g = goals.find((x) => x.id === Number(fd.get('goal_id')));
      const photo = fd.get('photo');
      const first = !checkins.some((c) => c.user_id === 1 && localDate(c.created_at) === localDate(Date.now()));
      const pts = todayCount(g.id) < g.max_per_day ? g.points : 0;
      const c = {
        id: nextId++, goal_id: g.id, pack_id: 1, user_id: 1, note: fd.get('note') || null, duration_min: Number(fd.get('duration_min')) || null,
        points_awarded: pts, bonus_points: 0, status: 'ok', created_at: new Date().toISOString(),
        photo_url: URL.createObjectURL(photo), reactors: [], flags: [],
      };
      checkins.push(c);
      const s = streak(1);
      if (first && s % 7 === 0) c.bonus_points = 5;
      setTimeout(() => {
        c.reactors.push([2, '🔥']);
        notifications.unshift({ id: Date.now(), type: 'reaction', payload: { title: 'Rohan reacted 🔥 to your check-in', body: `${g.emoji} ${g.name}`, url: '/#/feed?pack=1' }, read_at: null, created_at: new Date().toISOString() });
      }, 4000);
      return { checkin: c, points: pts, bonus: c.bonus_points, streak: s };
    }],
    ['POST', /^\/api\/checkins\/\d+\/react$/, (m, b, url) => {
      const c = checkins.find((x) => x.id === +url.split('/')[3]);
      const i = c.reactors.findIndex(([u, e]) => u === 1 && e === b.emoji);
      if (i >= 0) c.reactors.splice(i, 1); else c.reactors.push([1, b.emoji]);
      return { item: feedItem(c) };
    }],
    ['POST', /^\/api\/checkins\/\d+\/flag$/, (m, b, url) => {
      const c = checkins.find((x) => x.id === +url.split('/')[3]);
      if (!c.flags.includes(1)) c.flags.push(1);
      if (c.flags.length >= 2) c.status = 'under_review';
      return { item: feedItem(c) };
    }],
    ['POST', /^\/api\/checkins\/\d+\/resolve$/, (m, b, url) => {
      const c = checkins.find((x) => x.id === +url.split('/')[3]);
      c.status = b.outcome === 'removed' ? 'removed' : 'ok';
      if (c.status === 'ok') c.flags = [];
      return { ok: true };
    }],
    ['DELETE', /^\/api\/checkins\/\d+$/, (m, b, url) => { checkins = checkins.filter((x) => x.id !== +url.split('/')[3]); return { ok: true }; }],
    ['GET', /^\/api\/notifications$/, () => ({ items: notifications })],
    ['POST', /^\/api\/notifications\/read$/, () => { notifications.forEach((n) => { n.read_at = n.read_at || new Date().toISOString(); }); return { ok: true }; }],
    ['POST', /^\/api\/(events|push\/)/, () => ({ ok: true })],
    ['GET', /^\/api\/admin\/email$/, () => ({ enabled: true, has_api_key: true, from: 'you@example.com', recent: [] })],
    ['POST', /^\/api\/admin\/email\/test$/, () => ({ ok: true, to: me().email })],
    ['GET', /^\/api\/admin\/email$/, () => ({ enabled: true, has_api_key: true, from: 'you@example.com', recent: [] })],
    ['POST', /^\/api\/admin\/email\/test$/, () => ({ ok: true, to: me().email })],
    ['GET', /^\/api\/admin\/metrics$/, () => ({
      generated_at: new Date().toISOString(),
      totals: { members: 15, active_7d: 13, checkins_7d: 71, packs: 3, storage_mb: 118 },
      success: [
        { area: 'North star', name: 'Verified check-ins per active member (7 days)', value: 5.5, unit: '', target: '≥ 5', status: 'green' },
        { area: 'Activation', name: 'Day-1 activation', value: 73.3, unit: '%', target: '≥ 70%', status: 'green' },
        { area: 'Activation', name: 'Median minutes to first check-in', value: 14, unit: ' min', target: '< 10 min', status: 'red' },
        { area: 'Engagement', name: 'Goal completion rate (this week)', value: 58, unit: '%', target: '≥ 60%', status: 'amber' },
        { area: 'Retention', name: 'Members logging 4+ days in the last 7', value: 53.3, unit: '%', target: '≥ 50%', status: 'green' },
        { area: 'Retention', name: 'Median current streak', value: 4, unit: ' days', target: '≥ 5 days', status: 'amber' },
        { area: 'Reminders', name: 'Reminder conversion (check-in within 2h)', value: 34.6, unit: '%', target: '≥ 30%', status: 'green' },
        { area: 'Social', name: 'App opens from a friend notification', value: 21.4, unit: '%', target: '≥ 25%', status: 'amber' },
        { area: 'Social', name: 'Reactions per check-in', value: 1.8, unit: '', target: '≥ 1.5', status: 'green' },
        { area: 'Pack health', name: 'Packs with 3+ members logging this week', value: 100, unit: '%', target: '100%', status: 'green' },
      ],
      guardrails: [
        { name: 'Members who muted a pack or turned off push (7 days)', value: 6.7, unit: '%', threshold: '> 15%', status: 'green' },
        { name: 'Notifications per member per day', value: 6.9, unit: '', threshold: '> 8', status: 'amber' },
        { name: 'Check-ins flagged as sus', value: 2.8, unit: '%', threshold: '> 5%', status: 'green' },
        { name: 'Wrongful flags (reviews cleared, 30 days)', value: 50, unit: '%', threshold: '> 50%', status: 'amber' },
        { name: 'Proof upload failure rate', value: 1.4, unit: '%', threshold: '> 2%', status: 'green' },
        { name: 'Time to log a check-in (p75)', value: 38, unit: ' s', threshold: '> 45 s', status: 'green' },
        { name: 'API latency (p95, since last restart)', value: 212, unit: ' ms', threshold: '> 800 ms', status: 'green' },
        { name: 'Reminder lateness (p95)', value: 5, unit: ' min', threshold: '> 20 min', status: 'green' },
        { name: 'Members who left a pack (7 days)', value: 0, unit: '%', threshold: '> 5%', status: 'green' },
        { name: 'Photo storage per member', value: 7.9, unit: ' MB', threshold: '> 30 MB', status: 'green' },
        { name: 'Privacy incidents', value: null, unit: '', threshold: '> 0', status: 'manual', note: 'Photos are only served to pack members; track incidents by hand' },
        { name: 'Hosting cost', value: null, unit: '', threshold: '> $0 / month', status: 'manual', note: 'Check the usage pages of your host and Supabase' },
      ],
    })],
  ];

  async function handle(method, url, body) {
    await new Promise((r) => setTimeout(r, 120));
    const path = url.split('?')[0];
    const route = routes.find(([m, re]) => m === method && re.test(path));
    if (!route) err(404, 'Not in the prototype');
    return JSON.parse(JSON.stringify(route[2](method, body, url)));
  }

  window.MockApi = { handle, samplePhoto: (emoji, user) => samplePhoto(emoji, user, Math.floor(Math.random() * 5)) };
})();
