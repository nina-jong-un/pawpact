/* PawPact front end: a small single-page app with hash routes, no framework. */
(function () {
  const DEMO = Boolean(window.PAWPACT_DEMO);
  const M = window.Mascot;
  const $app = document.getElementById('app');
  const isTouch = window.matchMedia('(pointer: coarse)').matches;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const MAX_PHOTO_AGE_MS = 15 * 60 * 1000;
  const REACTIONS = ['🔥', '💪', '👏', '😹', '🐶'];
  const COLOR_KEYS = Object.keys(M.COLORS);

  const S = {
    me: null, packs: [], unread: 0, isAdmin: false, vapid: null,
    packId: null, pack: null, feed: [], feedDone: false,
    authTab: 'signup', signup: { kind: 'cat', color: 'peach' }, invite: null, error: null,
    log: null, board: { scope: 'week', rows: null }, metrics: null, pushOn: false,
  };

  // ---------- utilities ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tzGuess = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  function ago(ts) {
    const s = Math.max(1, Math.round((Date.now() - new Date(ts)) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
  }
  function toast(msg) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, qs] = h.split('?');
    return { name: path || 'home', params: Object.fromEntries(new URLSearchParams(qs || '')) };
  }
  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  async function api(method, url, body) {
    if (DEMO) return window.MockApi.handle(method, url, body);
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (body instanceof FormData) opts.body = body;
    else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong'); e.status = r.status; e.needsVerification = data.needs_verification; throw e; }
    return data;
  }
  const track = (name, properties) => api('POST', '/api/events', { name, properties }).catch(() => {});

  // ---------- data loading ----------
  async function loadMe(source) {
    const d = await api('GET', `/api/me${source ? `?open=${encodeURIComponent(source)}` : ''}`);
    S.me = d.user; S.packs = d.packs; S.unread = d.unread; S.isAdmin = d.is_admin; S.vapid = d.vapid_public_key;
    S.needsVerify = Boolean(d.needs_verification); S.emailEnabled = d.email_enabled !== false;
    let saved = null;
    try { saved = Number(localStorage.getItem('pawpact.pack')); } catch { /* storage blocked */ }
    if (!S.packs.find((p) => p.id === S.packId)) {
      S.packId = (S.packs.find((p) => p.id === saved) || S.packs[0] || {}).id || null;
    }
  }
  async function loadPack() {
    if (!S.packId) { S.pack = null; return; }
    S.pack = await api('GET', `/api/packs/${S.packId}`);
    try { localStorage.setItem('pawpact.pack', S.packId); } catch { /* storage blocked */ }
  }
  async function loadFeed(more) {
    const before = more && S.feed.length ? `?before=${S.feed[S.feed.length - 1].id}` : '';
    const d = await api('GET', `/api/packs/${S.packId}/feed${before}`);
    S.feed = more ? S.feed.concat(d.items) : d.items;
    S.feedDone = d.items.length < 20;
  }

  // ---------- shell ----------
  function topbar() {
    const options = S.packs.map((p) => `<option value="${p.id}" ${p.id === S.packId ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
    return `<header class="topbar">
      <div class="brand"><span class="paw">${M.PAW}</span>${S.packs.length ? `<select class="pack-switch" data-change="switchPack" aria-label="Switch pack">${options}<option value="new">＋ New or join a pack</option></select>` : 'PawPact'}</div>
      <button class="icon-btn" data-act="nav" data-to="#/notifications" aria-label="Notifications">🔔${S.unread ? `<span class="badge">${S.unread > 9 ? '9+' : S.unread}</span>` : ''}</button>
    </header>${DEMO ? '<div class="demo-banner">🧪 Clickable prototype with sample data. Nothing is saved.</div>' : ''}`;
  }
  function nav(active) {
    const a = (name, to, icon, label) => `<a href="${to}" class="${active === name ? 'on' : ''}"><span class="i">${icon}</span>${label}</a>`;
    return `<nav class="nav"><div class="nav-inner">
      ${a('home', '#/', '🏠', 'Today')}${a('feed', '#/feed', '📸', 'Feed')}
      <a href="#/log" class="log" aria-label="Log a check-in">＋</a>
      ${a('leaderboard', '#/leaderboard', '🏆', 'Ranks')}${a('me', '#/me', '🐾', 'Me')}
    </div></nav>`;
  }
  const page = (active, inner) => `<div class="app">${topbar()}${inner}</div>${nav(active)}`;

  // ---------- auth ----------
  function authView() {
    const su = S.authTab === 'signup';
    const kinds = ['cat', 'dog'].map((k) => `<button type="button" class="${S.signup.kind === k ? 'on' : ''}" data-act="pickKind" data-kind="${k}" aria-label="${k}">${M.svg(k, S.signup.color, 'happy')}</button>`).join('');
    const sw = COLOR_KEYS.map((c) => `<button type="button" class="swatch ${S.signup.color === c ? 'on' : ''}" style="background:${M.COLORS[c][0]}" data-act="pickColor" data-color="${c}" aria-label="${c}"></button>`).join('');
    return `<div class="app">
      <div class="hero">
        <div class="duo"><span class="wiggle">${M.svg('cat', 'peach', 'happy')}</span><span>${M.svg('dog', 'cocoa', 'happy')}</span></div>
        <h1>PawPact</h1>
        <p class="muted">Shared goals with your friends. Photo proof. A little friendly competition.</p>
        ${S.invite ? `<div class="card small">🐾 You're invited to join <b>${esc(S.invite.name)}</b> (${S.invite.members} members)</div>` : ''}
      </div>
      <div class="tabs"><button class="${su ? 'on' : ''}" data-act="authTab" data-tab="signup">Sign up</button><button class="${su ? '' : 'on'}" data-act="authTab" data-tab="login">Log in</button></div>
      <form class="card stack" data-form="${su ? 'signup' : 'login'}">
        ${S.error ? `<div class="error">${esc(S.error)}</div>` : ''}
        ${su ? `<div><label>Your name</label><input class="input" name="display_name" maxlength="30" required placeholder="e.g. Aanya"></div>` : ''}
        <div><label>Email</label><input class="input" name="email" type="email" autocomplete="email" required></div>
        <div><label>Password</label><input class="input" name="password" type="password" minlength="${su ? 8 : 1}" autocomplete="${su ? 'new-password' : 'current-password'}" required placeholder="${su ? 'At least 8 characters' : ''}"></div>
        ${su ? `<div><label>Pick your buddy</label><div class="avatar-pick">${kinds}</div></div>
        <div><label>Colour</label><div class="swatches">${sw}</div></div>
        <div><label>Invite code <span class="muted">(optional)</span></label><input class="input" name="invite_code" maxlength="6" value="${esc(S.invite?.code || '')}" style="text-transform:uppercase" placeholder="ABC123"></div>` : ''}
        <button class="btn block">${su ? 'Create my account 🐾' : 'Log in'}</button>
      </form>
      ${DEMO ? '<p class="center small muted">Prototype: any email and password works.</p>' : ''}
    </div>`;
  }

  // ---------- verify email (one-time code) ----------
  function verifyView() {
    return `<div class="app">
      <div class="hero">
        <div class="duo"><span class="wiggle">${M.svg(S.me.avatar_kind, S.me.avatar_color, 'happy')}</span></div>
        <h1>Check your inbox 📬</h1>
        <p class="muted">We sent a 6-digit code to <b>${esc(S.me.email)}</b>. It can take a minute, and it may land in spam or Promotions.</p>
      </div>
      <form class="card stack" data-form="verify">
        ${S.error ? `<div class="error">${esc(S.error)}</div>` : ''}
        <div><label>Your code</label><input class="input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="123456" style="font-size:1.6rem;letter-spacing:.35em;text-align:center"></div>
        <button class="btn block">Verify email</button>
      </form>
      <p class="center"><button class="btn ghost" data-act="resendCode">Send a new code</button> · <button class="btn ghost" data-act="logout">Use a different email</button></p>
      ${DEMO ? '<p class="center small muted">Prototype: any 6 digits work.</p>' : ''}
    </div>`;
  }

  // ---------- welcome (no pack yet) ----------
  function welcomeView() {
    const chosen = S.templates || (S.templates = ['study', 'gym']);
    const t = [['study', '📚 Study'], ['gym', '🏋️ Gym or cardio'], ['run', '🏃 Run'], ['read', '📖 Read'], ['water', '💧 Water']];
    return `<div class="app">
      ${S.packs.length ? topbar() : '<header class="topbar"><div class="brand"><span class="paw">' + M.PAW + '</span>PawPact</div></header>'}
      <div class="greet"><div class="mascot">${M.svg(S.me.avatar_kind, S.me.avatar_color, 'happy')}</div>
        <div class="bubble">Hi ${esc(S.me.display_name)}! Start a pack with your friends, or join one with a code.</div></div>
      <form class="card stack" data-form="createPack" style="margin-top:16px">
        <h2>🐾 Start a pack</h2>
        <div><label>Pack name</label><input class="input" name="name" maxlength="40" required placeholder="Exam Season Squad"></div>
        <div><label>Shared goals</label><div class="goal-pick">${t.map(([k, l]) => `<button type="button" class="chip ${chosen.includes(k) ? 'on' : ''}" data-act="toggleTemplate" data-key="${k}">${l}</button>`).join('')}</div>
        <p class="small muted">You can add custom goals later in Me → Pack settings.</p></div>
        <button class="btn block">Create pack</button>
      </form>
      <form class="card stack" data-form="joinPack">
        <h2>🔑 Join with a code</h2>
        <input class="input" name="code" maxlength="6" required placeholder="ABC123" style="text-transform:uppercase">
        <button class="btn soft block">Join pack</button>
      </form>
      ${S.packs.length ? '<p class="center"><a href="#/">← Back</a></p>' : ''}
    </div>`;
  }

  // ---------- home ----------
  function goalProgress(g) {
    const daily = g.cadence === 'daily';
    const done = daily ? g.my_today : g.my_week;
    const target = g.target_per_period;
    return { done, target, pct: Math.min(100, Math.round((done / target) * 100)), label: daily ? 'today' : 'this week', complete: done >= target };
  }
  function homeView() {
    const { goals, me, leaderboard, pack } = S.pack;
    const prog = goals.map(goalProgress);
    const allDone = goals.length && prog.every((p) => p.complete);
    const noneToday = goals.every((g) => g.my_today === 0);
    const mood = allDone ? 'happy' : noneToday ? 'sleepy' : 'normal';
    const buddy = S.me.avatar_kind === 'dog' ? 'Biscuit' : 'Miso';
    const msg = !goals.length ? 'No goals yet. The pack owner can add some in Me → Pack settings.'
      : allDone ? `All done! ${buddy} is doing happy zoomies 🎉`
      : noneToday ? `${buddy} is waiting for today's first proof 📸`
      : `Nice going! ${prog.filter((p) => !p.complete).length} goal${prog.filter((p) => !p.complete).length > 1 ? 's' : ''} left.`;
    const rows = goals.map((g, i) => {
      const p = prog[i];
      return `<button class="goal ${p.complete ? 'done' : ''}" data-act="nav" data-to="#/log?goal=${g.id}">
        <span class="emoji tint-${i % 5}">${esc(g.emoji)}</span>
        <span class="info"><b>${esc(g.name)}</b><span class="small muted"> · ${p.done}/${p.target} ${p.label} · +${g.points}</span>
          <span class="bar"><i style="width:${p.pct}%"></i></span></span>
        <span class="plus">${p.complete ? '✓' : '+'}</span></button>`;
    }).join('');
    const top = leaderboard.slice(0, 3).map((m) => `<div class="rank-row ${m.id === S.me.id ? 'me' : ''}"><span class="n">${['🥇', '🥈', '🥉'][m.rank - 1] || m.rank}</span>${M.avatar(m)}<div class="grow"><b>${esc(m.display_name)}</b><div class="small muted">🔥 ${m.streak} day streak</div></div><span class="pts">${m.points}</span></div>`).join('');
    const iosHint = isIOS && !isStandalone && !DEMO
      ? `<div class="card small" style="margin-top:14px">📲 <b>Get reminders on iPhone:</b> tap the Share button, then <b>Add to Home Screen</b>, and open PawPact from there.</div>` : '';
    return page('home', `
      <div class="greet"><div class="mascot ${allDone ? 'wiggle' : ''}">${M.svg(S.me.avatar_kind, S.me.avatar_color, mood)}</div><div class="bubble">${msg}</div></div>
      <div class="stats">
        <div class="stat flame"><b>🔥 ${me ? me.streak : 0}</b><span>day streak</span></div>
        <div class="stat"><b>⭐ ${me ? me.points : 0}</b><span>points this week</span></div>
        <div class="stat"><b>🏆 #${me ? me.rank : '-'}</b><span>of ${leaderboard.length}</span></div>
      </div>
      ${iosHint}
      <div class="section-title"><h2>Today's goals</h2><span class="small muted">tap to log</span></div>
      ${rows || '<div class="card muted">No goals yet.</div>'}
      <div class="section-title"><h2>This week in ${esc(pack.name)}</h2><a href="#/leaderboard">See all</a></div>
      <div class="card">${top}</div>
      ${leaderboard.length < 2 ? inviteCard() : ''}
    `);
  }
  function inviteLink() {
    return `${location.origin}${location.pathname}#/join/${S.pack.pack.invite_code}`;
  }
  function inviteCard() {
    return `<div class="card stack" style="margin-top:14px"><h3>👋 Invite your friends</h3>
      <p class="small muted" style="margin:0">Share this link, or give them the code <b style="letter-spacing:.1em">${S.pack.pack.invite_code}</b>.</p>
      <button class="btn soft block" data-act="share">Share invite link</button></div>`;
  }

  // ---------- log a check-in ----------
  function logView() {
    const goals = S.pack.goals;
    if (!S.log) S.log = { goalId: Number(route().params.goal) || goals[0]?.id, startedAt: Date.now(), source: route().params.from || 'home' };
    const L = S.log;
    const chips = goals.map((g) => `<button class="chip ${g.id === L.goalId ? 'on' : ''}" data-act="pickGoal" data-id="${g.id}">${esc(g.emoji)} ${esc(g.name)}</button>`).join('');
    let capture;
    if (L.previewUrl) {
      capture = `<img src="${L.previewUrl}" alt="Your proof photo"><div class="actions"><button class="btn soft" data-act="retake">↺ Retake</button></div>`;
    } else if (L.webcam) {
      capture = `<video id="cam" autoplay playsinline muted></video><div class="actions"><button class="btn" data-act="snap">📸 Snap</button><button class="btn soft" data-act="stopCam">Cancel</button></div>`;
    } else {
      const buttons = DEMO
        ? `<label class="btn soft" style="margin:0">📷 Choose a photo<input type="file" accept="image/*" data-change="photo" hidden></label>`
        : isTouch
        ? `<label class="btn" style="margin:0">🤳 Selfie<input type="file" accept="image/*" capture="user" data-change="photo" hidden></label>
           <label class="btn soft" style="margin:0">📷 Camera<input type="file" accept="image/*" capture="environment" data-change="photo" hidden></label>`
        : `<button class="btn" data-act="webcam">📸 Open camera</button>`;
      capture = `<div><div style="width:96px;margin:0 auto">${M.svg(S.me.avatar_kind, S.me.avatar_color, 'normal')}</div>
        <h3>Snap your proof</h3><p class="small muted" style="margin:6px 16px 14px">A photo of you doing it, taken right now.</p>
        <div class="row" style="justify-content:center;flex-wrap:wrap">${buttons}</div>
        ${DEMO ? '<p><button class="btn" data-act="samplePhoto">🎲 Use a sample photo</button></p><p class="small muted" style="margin:0 16px">The real app opens your camera here.</p>' : ''}</div>`;
    }
    const durations = [15, 30, 45, 60, 90, 120].map((d) => `<option value="${d}" ${L.duration == d ? 'selected' : ''}>${d < 60 ? `${d} min` : `${d / 60} h`.replace('1.5 h', '1 h 30')}</option>`).join('');
    return page('log', `
      <div class="section-title"><h1>Log it 🐾</h1><a href="#/">Cancel</a></div>
      ${goals.length ? `<div class="goal-pick">${chips}</div>` : '<div class="card">No goals yet.</div>'}
      <div class="capture" style="margin-top:14px">${capture}</div>
      <div class="guard" style="margin-top:12px"><span>🛡️</span><span>Proof must be taken right now. Gallery uploads are off, so the pack can trust every check-in.</span></div>
      ${L.error ? `<div class="error" style="margin-top:12px">${esc(L.error)}</div>` : ''}
      <div class="card stack" style="margin-top:14px">
        <div><label>Note <span class="muted">(optional)</span></label><input class="input" id="note" maxlength="140" placeholder="leg day 🦵" value="${esc(L.note || '')}"></div>
        <div><label>How long?</label><select class="input" id="duration"><option value="">Skip</option>${durations}</select></div>
        <button class="btn block" data-act="post" ${L.blob && L.goalId && !L.posting ? '' : 'disabled'}>${L.posting ? 'Posting…' : 'Post check-in'}</button>
      </div>`);
  }

  async function compress(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.78));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  async function setPhoto(blob, capturedAt) {
    const small = await compress(blob);
    if (S.log.previewUrl) URL.revokeObjectURL(S.log.previewUrl);
    Object.assign(S.log, { blob: small, capturedAt, previewUrl: URL.createObjectURL(small), error: null, webcam: false });
    render();
  }
  function stopStream() {
    if (S.stream) { S.stream.getTracks().forEach((t) => t.stop()); S.stream = null; }
  }
  async function startWebcam() {
    try {
      S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      S.log.webcam = true;
      render();
      document.getElementById('cam').srcObject = S.stream;
    } catch (err) {
      track('camera_denied', { error: err.name });
      S.log.error = 'Camera blocked. Allow camera access in your browser settings to post proof.';
      render();
    }
  }
  function snap() {
    const v = document.getElementById('cam');
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    stopStream();
    c.toBlob((b) => setPhoto(b, Date.now()), 'image/jpeg', 0.9);
  }
  function samplePhoto() {
    const g = S.pack.goals.find((x) => x.id === S.log.goalId) || S.pack.goals[0];
    const url = window.MockApi.samplePhoto(g ? g.emoji : '⭐', S.me);
    const svg = decodeURIComponent(url.split(',')[1]);
    const b = new Blob([svg], { type: 'image/svg+xml' });
    Object.assign(S.log, { blob: b, capturedAt: Date.now(), previewUrl: URL.createObjectURL(b), error: null });
    render();
  }
  async function postCheckin() {
    const L = S.log;
    L.note = document.getElementById('note').value;
    L.duration = document.getElementById('duration').value;
    L.posting = true; render();
    const fd = new FormData();
    fd.append('goal_id', L.goalId);
    fd.append('note', L.note);
    if (L.duration) fd.append('duration_min', L.duration);
    fd.append('captured_at', L.capturedAt);
    fd.append('started_at', L.startedAt);
    fd.append('source', L.source);
    fd.append('photo', L.blob, 'proof.jpg');
    try {
      const r = await api('POST', '/api/checkins', fd);
      const goal = S.pack.goals.find((g) => g.id === L.goalId);
      S.log = null;
      await loadPack();
      celebrate(r, goal);
    } catch (err) {
      L.posting = false;
      L.error = err.message;
      if (!DEMO && !err.status) track('photo_upload_failed', { error: 'network' });
      render();
    }
  }
  function celebrate(r, goal) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const el = document.createElement('div');
    el.className = 'celebrate';
    const total = r.points + r.bonus;
    el.innerHTML = `<div class="box">
      <svg class="big" viewBox="0 0 100 100">${M.svg(S.me.avatar_kind, S.me.avatar_color, 'happy').replace(/^<svg[^>]*>|<\/svg>$/g, '')}</svg>
      <div class="plus">${total ? `+${total}` : 'Logged!'}</div>
      <p style="font-weight:800;margin:4px 0">${esc(goal?.emoji || '')} ${esc(goal?.name || '')} logged · 🔥 ${r.streak} day streak</p>
      ${r.bonus ? `<p class="muted" style="margin:0">Streak bonus +${r.bonus}! 🎉</p>` : ''}
      ${!r.points ? `<p class="muted small" style="margin:0">Daily cap reached for this goal, so no extra points. Still counts for the feed!</p>` : ''}
      <p style="margin-top:18px"><button class="btn">See it in the feed</button></p></div>`;
    document.body.appendChild(el);
    if (!reduce) {
      for (let i = 0; i < 18; i++) {
        const p = document.createElement('div');
        p.className = 'paw-confetti';
        p.innerHTML = ['🐾', '⭐', '💖', '🦴', '🐟'][i % 5];
        p.style.left = `${Math.random() * 100}vw`;
        p.style.animationDelay = `${Math.random() * 0.5}s`;
        document.body.appendChild(p);
        setTimeout(() => p.remove(), 2400);
      }
    }
    el.addEventListener('click', () => { el.remove(); go('#/feed'); });
  }

  // ---------- feed ----------
  function postCard(c) {
    const mine = c.user_id === S.me.id;
    const owner = S.pack.pack.role === 'owner';
    const pts = c.points_awarded + c.bonus_points;
    const reacts = REACTIONS.map((e) => {
      const n = c.reactions[e] || 0;
      const on = c.my_reactions.includes(e);
      return `<button class="react ${on ? 'on' : ''}" data-act="react" data-id="${c.id}" data-emoji="${e}">${e}${n ? ` ${n}` : ''}</button>`;
    }).join('');
    const review = c.status === 'under_review'
      ? `<div class="review">🤔 Under review: ${c.flag_count} friends think this is sus. Points on hold.
          ${owner && !mine ? `<div class="row" style="margin-top:8px"><button class="btn mint" data-act="resolve" data-id="${c.id}" data-outcome="cleared">Looks legit</button><button class="btn soft" data-act="resolve" data-id="${c.id}" data-outcome="removed">Remove</button></div>` : ''}</div>` : '';
    return `<article class="post">
      <div class="post-head">${M.avatar(c)}<div class="who"><b>${esc(c.display_name)}${mine ? ' (you)' : ''}</b><span class="small muted">${ago(c.created_at)}${c.duration_min ? ` · ${c.duration_min} min` : ''}</span></div>
        ${mine ? `<button class="btn ghost small" data-act="deleteCheckin" data-id="${c.id}" aria-label="Delete">🗑️</button>` : ''}</div>
      <div class="post-photo"><img src="${esc(c.photo_url)}" alt="Proof photo from ${esc(c.display_name)}" loading="lazy">
        <span class="tag">${esc(c.goal_emoji)} ${esc(c.goal_name)}</span><span class="pts">${pts ? `+${pts}` : 'over cap'}</span>${review}</div>
      <div class="post-body">${c.note ? `<div>${esc(c.note)}</div>` : ''}
        <div class="reacts">${reacts}${mine || c.status !== 'ok' ? '' : `<button class="sus ${c.i_flagged ? 'on' : ''}" data-act="flag" data-id="${c.id}" ${c.i_flagged ? 'disabled' : ''}>🤔 ${c.i_flagged ? 'Flagged' : 'Sus?'}</button>`}</div></div>
    </article>`;
  }
  function feedView() {
    const posts = S.feed.map(postCard).join('');
    return page('feed', `
      <div class="section-title"><h1>Pack feed</h1><span class="small muted">${S.feed.length} check-ins</span></div>
      ${posts || `<div class="card empty">${M.svg('dog', 'cocoa', 'sleepy')}<h3>No check-ins yet</h3><p class="muted">Be the first! Tap ＋ to post your proof.</p></div>`}
      ${S.feed.length && !S.feedDone ? '<p class="center"><button class="btn soft" data-act="moreFeed">Load more</button></p>' : ''}`);
  }

  // ---------- leaderboard ----------
  function leaderboardView() {
    const rows = S.board.rows || [];
    const tab = (k, l) => `<button class="${S.board.scope === k ? 'on' : ''}" data-act="boardScope" data-scope="${k}">${l}</button>`;
    const pod = (m, cls) => m ? `<div class="pod ${cls}">${cls === 'p1' ? '<span class="crown">👑</span>' : ''}${M.avatar(m, cls === 'p1' ? 'xl' : 'lg', cls === 'p1' ? 'happy' : 'normal')}<b class="small">${esc(m.display_name)}</b><div class="block">${m.points}<div class="small">pts</div></div></div>` : '<div></div>';
    const list = rows.map((m) => `<div class="rank-row ${m.id === S.me.id ? 'me' : ''}"><span class="n">${m.rank}</span>${M.avatar(m)}
      <div class="grow"><b>${esc(m.display_name)}</b><div class="small muted">🔥 ${m.streak} · ${m.checkins} check-ins${m.completion !== null ? ` · ${m.completion}% of goals` : ''}</div>
      ${m.completion !== null ? `<div class="mini-bar"><i style="width:${m.completion}%"></i></div>` : ''}</div><span class="pts">${m.points}</span></div>`).join('');
    return page('leaderboard', `
      <div class="section-title"><h1>Leaderboard</h1></div>
      <div class="tabs">${tab('week', 'This week')}${tab('last_week', 'Last week')}${tab('all', 'All time')}</div>
      ${S.board.rows === null ? '<p class="center muted">Loading…</p>' : `
      <div class="podium">${pod(rows[1], 'p2')}${pod(rows[0], 'p1')}${pod(rows[2], 'p3')}</div>
      <div class="card">${list}</div>
      <p class="small muted center">Weeks reset Monday 00:00 (${esc(S.pack.pack.timezone)}). +5 bonus every 7-day streak. Ties go to higher goal completion.</p>`}`);
  }

  // ---------- notifications ----------
  function notificationsView() {
    const items = S.notifs || [];
    const list = items.map((n) => `<a class="notif" href="${esc((n.payload.url || '/').replace(/^\//, ''))}"><span class="dot ${n.read_at ? 'read' : ''}"></span>
      <div><b>${esc(n.payload.title)}</b><div class="small muted">${esc(n.payload.body || '')}</div><div class="small muted">${ago(n.created_at)}</div></div></a>`).join('');
    return page('notifications', `
      <div class="section-title"><h1>Notifications</h1></div>
      <div class="card">${list || `<div class="empty">${M.svg('cat', 'lilac', 'sleepy')}<p class="muted">All quiet. Your friends' check-ins will show up here.</p></div>`}</div>`);
  }

  // ---------- me / settings ----------
  function meView() {
    const u = S.me;
    const p = S.pack.pack;
    const owner = p.role === 'owner';
    const kinds = ['cat', 'dog'].map((k) => `<button type="button" class="${u.avatar_kind === k ? 'on' : ''}" data-act="meKind" data-kind="${k}">${M.svg(k, u.avatar_color, 'happy')}</button>`).join('');
    const sw = COLOR_KEYS.map((c) => `<button type="button" class="swatch ${u.avatar_color === c ? 'on' : ''}" style="background:${M.COLORS[c][0]}" data-act="meColor" data-color="${c}" aria-label="${c}"></button>`).join('');
    let zones = [u.timezone];
    try { zones = Intl.supportedValuesOf('timeZone'); } catch { /* old browser */ }
    if (!zones.includes(u.timezone)) zones.unshift(u.timezone);
    const goals = S.pack.goals.map((g) => `<div class="metric"><span style="font-size:1.3rem">${esc(g.emoji)}</span><div class="grow"><b>${esc(g.name)}</b><div class="small muted">${g.cadence === 'daily' ? `${g.target_per_period}× a day` : `${g.target_per_period}× a week`} · max ${g.max_per_day}/day · ${g.points} pts</div></div>${owner ? `<button class="btn ghost small" data-act="archiveGoal" data-id="${g.id}">Archive</button>` : ''}</div>`).join('');
    return page('me', `
      <div class="card center" style="margin-top:8px">${M.avatar(u, 'xl', 'happy')}<h2 style="margin-top:8px">${esc(u.display_name)}</h2><div class="small muted">${esc(u.email)}</div></div>

      <form class="card stack" data-form="profile">
        <h2>Profile</h2>
        <div><label>Name</label><input class="input" name="display_name" maxlength="30" value="${esc(u.display_name)}"></div>
        <div><label>Buddy</label><div class="avatar-pick">${kinds}</div></div>
        <div><label>Colour</label><div class="swatches">${sw}</div></div>
        <div><label>Daily reminder</label><div class="row"><input class="input" type="time" name="reminder_time" value="${u.reminder_time || ''}" style="flex:1"><button type="button" class="btn soft" data-act="reminderOff">Off</button></div>
          <p class="small muted" style="margin:6px 0 0">Only sent if you haven't hit today's goals yet.</p></div>
        <div><label>Time zone</label><select class="input" name="timezone">${zones.map((z) => `<option ${z === u.timezone ? 'selected' : ''}>${esc(z)}</option>`).join('')}</select></div>
        <button class="btn block">Save</button>
      </form>

      ${S.emailEnabled ? `<div class="card stack">
        <h2>Email</h2>
        <div class="row between"><span>Friend check-ins by email</span><button class="btn soft" data-act="emailToggle" data-key="email_friends">${u.email_friends ? '📧 On' : 'Off'}</button></div>
        <div class="row between"><span>Daily reminder by email</span><button class="btn soft" data-act="emailToggle" data-key="email_reminders">${u.email_reminders ? '📧 On' : 'Off'}</button></div>
        <p class="small muted" style="margin:0">Sent to ${esc(u.email)}. At most 3 friend emails an hour; reminders only if you haven't logged yet.</p>
      </div>` : ''}

      <div class="card stack">
        <h2>Notifications</h2>
        <div class="row between"><span>Push on this device</span><button class="btn ${S.pushOn ? 'soft' : ''}" data-act="${S.pushOn ? 'pushOff' : 'pushOn'}">${S.pushOn ? 'Turn off' : 'Turn on'}</button></div>
        ${isIOS && !isStandalone && !DEMO ? '<p class="small muted" style="margin:0">On iPhone, push only works after you add PawPact to your Home Screen (Share → Add to Home Screen).</p>' : ''}
        <div class="row between"><span>Friend check-ins from ${esc(p.name)}</span><button class="btn soft" data-act="mute">${p.muted ? '🔕 Muted' : '🔔 On'}</button></div>
      </div>

      <div class="card stack">
        <div class="row between"><h2>Pack settings</h2><span class="small muted">${owner ? 'You own this pack' : ''}</span></div>
        <div class="row between"><span>Invite code <b style="letter-spacing:.12em">${p.invite_code}</b></span><button class="btn soft" data-act="share">Share link</button></div>
        <div><h3 style="margin-bottom:4px">Goals</h3>${goals || '<p class="muted">No goals yet.</p>'}</div>
        ${owner ? `<form class="stack" data-form="addGoal" style="border-top:2px dashed var(--line);padding-top:12px">
          <h3>Add a goal</h3>
          <div class="row"><input class="input" name="emoji" value="⭐" maxlength="4" style="width:64px;text-align:center"><input class="input" name="name" placeholder="Meditate" maxlength="40" required></div>
          <div class="row"><select class="input" name="cadence"><option value="daily">Daily</option><option value="weekly">Weekly</option></select>
            <input class="input" type="number" name="target_per_period" min="1" max="50" value="1" title="Target per day or week"></div>
          <div class="row"><input class="input" type="number" name="max_per_day" min="1" max="10" value="1" title="Max scoring check-ins per day"><input class="input" type="number" name="points" min="0" max="100" value="10" title="Points"></div>
          <p class="small muted" style="margin:0">Target per period · max scoring check-ins a day · points each</p>
          <button class="btn soft block">Add goal</button></form>` : ''}
        <div class="row"><button class="btn soft" data-act="nav" data-to="#/welcome">＋ New or join a pack</button><button class="btn ghost" data-act="leave">Leave pack</button></div>
      </div>
      ${S.isAdmin ? '<a class="btn mint block" href="#/admin" style="margin-top:14px">📊 Metrics dashboard</a>' : ''}
      <p class="center"><button class="btn ghost" data-act="logout">Log out</button></p>`);
  }

  // ---------- admin metrics ----------
  function adminView() {
    const m = S.metrics;
    if (!m) return page('me', '<p class="center muted">Loading metrics…</p>');
    const fmt = (x) => (x.value === null || x.value === undefined ? '–' : `${x.value}${x.unit}`);
    const success = m.success.map((x) => `<div class="metric"><div class="grow"><div class="small muted">${esc(x.area)}</div><b>${esc(x.name)}</b><div class="small muted">Target ${esc(x.target)}</div></div><span class="val">${fmt(x)}</span><span class="pill ${x.status}">${x.status === 'nodata' ? 'no data' : x.status}</span></div>`).join('');
    const guards = m.guardrails.map((x) => `<div class="metric"><div class="grow"><b>${esc(x.name)}</b><div class="small muted">Act if ${esc(x.threshold)}${x.note ? ` · ${esc(x.note)}` : ''}</div></div><span class="val">${fmt(x)}</span><span class="pill ${x.status}">${x.status === 'nodata' ? 'no data' : x.status}</span></div>`).join('');
    const t = m.totals;
    return page('me', `
      <div class="section-title"><h1>📊 Metrics</h1><a href="#/me">Back</a></div>
      <div class="stats"><div class="stat"><b>${t.members}</b><span>members</span></div><div class="stat"><b>${t.active_7d}</b><span>active (7d)</span></div><div class="stat"><b>${t.checkins_7d}</b><span>check-ins (7d)</span></div></div>
      <div class="section-title"><h2>Success metrics</h2></div><div class="card">${success}</div>
      <div class="section-title"><h2>Guardrails</h2></div><div class="card">${guards}</div>
      <div class="section-title"><h2>Email check</h2></div>
      <div class="card stack">
        ${S.emailStatus ? `<div class="small">Email is <b>${S.emailStatus.enabled ? 'on' : 'off'}</b>${S.emailStatus.from ? ` · sender ${esc(S.emailStatus.from)}` : ''}${!S.emailStatus.has_api_key ? ' · BREVO_API_KEY missing' : ''}${!S.emailStatus.from ? ' · EMAIL_FROM missing' : ''}</div>
        ${S.emailStatus.recent.map((e) => `<div class="small"><span class="pill ${e.name === 'email_sent' ? 'green' : 'red'}">${e.name === 'email_sent' ? 'sent' : e.name === 'email_failed' ? 'failed' : 'skipped'}</span> ${esc(e.properties.kind || '')} · ${ago(e.created_at)}${e.properties.detail ? `<div class="muted" style="word-break:break-word">${esc(e.properties.detail)}</div>` : ''}</div>`).join('')}` : ''}
        ${S.emailTest ? `<div class="${S.emailTest.ok ? 'guard' : 'error'}">${S.emailTest.ok ? `✅ Sent to ${esc(S.emailTest.to)}. Check your inbox and spam.` : `Brevo said: ${esc(S.emailTest.detail || 'unknown error')}${S.emailTest.status ? ` (HTTP ${S.emailTest.status})` : ''}`}</div>` : ''}
        <button class="btn soft block" data-act="testEmail">📧 Send me a test email</button>
      </div>
      <p class="small muted center">Last 7 days unless stated · ${new Date(m.generated_at).toLocaleString()}</p>`);
  }

  // ---------- push ----------
  function b64ToBytes(b64) {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  }
  async function refreshPushState() {
    if (DEMO || !('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    S.pushOn = Boolean(reg && (await reg.pushManager.getSubscription()));
  }
  async function pushOn() {
    if (DEMO) { S.pushOn = true; toast('🔔 In the real app, your browser would ask for permission here'); return render(); }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      return toast(isIOS ? 'On iPhone, add PawPact to your Home Screen first, then turn this on there.' : "This browser doesn't support push. You'll still see the 🔔 in the app.");
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Notifications are blocked. You can allow them in your browser settings.');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(S.vapid) });
    await api('POST', '/api/push/subscribe', sub.toJSON());
    S.pushOn = true;
    toast('🔔 Notifications on!');
    render();
  }
  async function pushOff() {
    if (!DEMO) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && (await reg.pushManager.getSubscription());
      if (sub) { await api('POST', '/api/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
    }
    S.pushOn = false;
    render();
  }

  // ---------- actions ----------
  const actions = {
    nav: (el) => go(el.dataset.to),
    authTab: (el) => { S.authTab = el.dataset.tab; S.error = null; render(); },
    pickKind: (el) => { S.signup.kind = el.dataset.kind; keepForm(render); },
    pickColor: (el) => { S.signup.color = el.dataset.color; keepForm(render); },
    toggleTemplate: (el) => {
      const k = el.dataset.key;
      S.templates = S.templates.includes(k) ? S.templates.filter((x) => x !== k) : S.templates.concat(k);
      keepForm(render);
    },
    pickGoal: (el) => { S.log.goalId = Number(el.dataset.id); render(); },
    webcam: startWebcam,
    snap,
    stopCam: () => { stopStream(); S.log.webcam = false; render(); },
    retake: () => { if (S.log.previewUrl) URL.revokeObjectURL(S.log.previewUrl); Object.assign(S.log, { blob: null, previewUrl: null }); render(); },
    samplePhoto,
    post: postCheckin,
    react: async (el) => {
      const { item } = await api('POST', `/api/checkins/${el.dataset.id}/react`, { emoji: el.dataset.emoji });
      S.feed = S.feed.map((c) => (c.id === item.id ? item : c)); render();
    },
    flag: async (el) => {
      if (!confirmInline(el, 'Flag as sus? Tap again')) return;
      const { item } = await api('POST', `/api/checkins/${el.dataset.id}/flag`, {});
      S.feed = S.feed.map((c) => (c.id === item.id ? item : c));
      toast(item.status === 'under_review' ? '🤔 Sent for review. Points are on hold.' : '🤔 Flagged. One more flag puts it under review.');
      render();
    },
    resolve: async (el) => {
      await api('POST', `/api/checkins/${el.dataset.id}/resolve`, { outcome: el.dataset.outcome });
      await Promise.all([loadFeed(), loadPack()]); render();
    },
    deleteCheckin: async (el) => {
      if (!confirmInline(el, 'Delete? Tap again')) return;
      await api('DELETE', `/api/checkins/${el.dataset.id}`);
      await Promise.all([loadFeed(), loadPack()]); render();
    },
    moreFeed: async () => { await loadFeed(true); render(); },
    boardScope: async (el) => {
      S.board = { scope: el.dataset.scope, rows: null }; render();
      S.board.rows = (await api('GET', `/api/packs/${S.packId}/leaderboard?scope=${S.board.scope}`)).leaderboard; render();
    },
    share: async () => {
      const url = inviteLink();
      const text = `Join my pack "${S.pack.pack.name}" on PawPact 🐾 Code: ${S.pack.pack.invite_code}`;
      if (navigator.share) { try { await navigator.share({ title: 'PawPact', text, url }); return; } catch { /* cancelled */ } }
      try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('📋 Invite link copied'); } catch { toast(url); }
    },
    meKind: async (el) => { S.me = (await api('PATCH', '/api/me', { avatar_kind: el.dataset.kind })).user; keepForm(render); },
    meColor: async (el) => { S.me = (await api('PATCH', '/api/me', { avatar_color: el.dataset.color })).user; keepForm(render); },
    reminderOff: async () => { S.me = (await api('PATCH', '/api/me', { reminder_time: null })).user; toast('Reminders off'); render(); },
    pushOn, pushOff,
    testEmail: async () => {
      S.emailTest = await api('POST', '/api/admin/email/test');
      S.emailStatus = await api('GET', '/api/admin/email').catch(() => S.emailStatus);
      $app.innerHTML = adminView();
    },
    emailToggle: async (el) => {
      const k = el.dataset.key;
      S.me = (await api('PATCH', '/api/me', { [k]: !S.me[k] })).user;
      toast(S.me[k] ? '📧 Emails on' : 'Emails off'); render();
    },
    resendCode: async () => { await api('POST', '/api/auth/resend'); S.error = null; toast('📬 New code sent'); },
    mute: async () => {
      const muted = !S.pack.pack.muted;
      await api('PATCH', `/api/packs/${S.packId}/mute`, { muted });
      S.pack.pack.muted = muted; toast(muted ? '🔕 Friend check-ins muted for this pack' : '🔔 Friend check-ins on'); render();
    },
    archiveGoal: async (el) => {
      if (!confirmInline(el, 'Sure? Tap again')) return;
      await api('PATCH', `/api/goals/${el.dataset.id}`, { archived: true }); await loadPack(); render();
    },
    leave: async (el) => {
      if (!confirmInline(el, 'Leave? Tap again')) return;
      await api('POST', `/api/packs/${S.packId}/leave`); S.packId = null; await loadMe(); await loadPack();
      go(S.packId ? '#/' : '#/welcome');
    },
    logout: async () => { await api('POST', '/api/auth/logout'); S.me = null; try { localStorage.removeItem('pawpact.pack'); } catch { /* storage blocked */ } go('#/'); boot(); },
  };
  // Two-tap confirm without browser dialogs
  function confirmInline(el, label) {
    if (el.dataset.armed) return true;
    el.dataset.armed = '1';
    const old = el.innerHTML;
    el.textContent = label;
    setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.innerHTML = old; } }, 3000);
    return false;
  }
  // Re-render without losing what the user typed in a form
  function keepForm(fn) {
    const vals = {};
    document.querySelectorAll('form [name]').forEach((i) => { vals[i.name] = i.value; });
    fn();
    Object.entries(vals).forEach(([k, v]) => { const i = document.querySelector(`form [name="${k}"]`); if (i) i.value = v; });
  }

  const forms = {
    signup: async (f) => {
      const d = Object.fromEntries(new FormData(f));
      const r = await api('POST', '/api/auth/signup', { ...d, avatar_kind: S.signup.kind, avatar_color: S.signup.color, timezone: tzGuess() });
      if (r.joined_pack_id) S.packId = r.joined_pack_id;
      S.invite = null; history.replaceState(null, '', location.pathname + '#/');
      await boot();
    },
    login: async (f) => {
      await api('POST', '/api/auth/login', Object.fromEntries(new FormData(f)));
      if (S.invite) {
        try { const r = await api('POST', '/api/packs/join', { code: S.invite.code }); S.packId = r.pack.id; } catch { /* ignore */ }
        S.invite = null; history.replaceState(null, '', location.pathname + '#/');
      }
      await boot();
    },
    verify: async (f) => {
      const r = await api('POST', '/api/auth/verify', { code: new FormData(f).get('code') });
      if (r.joined_pack_id) S.packId = r.joined_pack_id;
      S.needsVerify = false;
      toast('✅ Email verified. Welcome to PawPact!');
      await boot();
    },
    createPack: async (f) => {
      const { pack } = await api('POST', '/api/packs', { name: new FormData(f).get('name'), timezone: tzGuess(), templates: S.templates });
      S.packId = pack.id; await loadMe(); await loadPack(); go('#/');
    },
    joinPack: async (f) => {
      const { pack } = await api('POST', '/api/packs/join', { code: new FormData(f).get('code') });
      S.packId = pack.id; await loadMe(); await loadPack(); toast(`🐾 Welcome to ${pack.name}!`); go('#/');
    },
    profile: async (f) => {
      const d = Object.fromEntries(new FormData(f));
      S.me = (await api('PATCH', '/api/me', { display_name: d.display_name, timezone: d.timezone, reminder_time: d.reminder_time || null })).user;
      toast('Saved 🐾'); render();
    },
    addGoal: async (f) => {
      await api('POST', `/api/packs/${S.packId}/goals`, Object.fromEntries(new FormData(f)));
      await loadPack(); toast('Goal added ⭐'); render();
    },
  };

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !actions[el.dataset.act]) return;
    e.preventDefault();
    try { await actions[el.dataset.act](el); } catch (err) { toast(err.message); }
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('button:not([type=button])');
    if (btn) btn.disabled = true;
    try { S.error = null; await forms[f.dataset.form](f); } catch (err) {
      if (['signup', 'login', 'verify'].includes(f.dataset.form)) { S.error = err.message; keepForm(render); } else toast(err.message);
    } finally { if (btn && btn.isConnected) btn.disabled = false; }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target.closest('[data-change]');
    if (!el) return;
    if (el.dataset.change === 'switchPack') {
      if (el.value === 'new') return go('#/welcome');
      S.packId = Number(el.value); await loadPack(); S.feed = []; S.feedLoaded = false; S.board = { scope: 'week', rows: null };
      render(); return;
    }
    if (el.dataset.change === 'photo') {
      const file = el.files[0];
      if (!file) return;
      // Guardrail: the photo must be fresh. Camera captures carry the current time.
      if (!DEMO && file.lastModified && Date.now() - file.lastModified > MAX_PHOTO_AGE_MS) {
        S.log.error = 'That photo looks older than 15 minutes. Please take a new one.';
        track('photo_upload_failed', { error: 'old_photo_client' });
        return render();
      }
      try { await setPhoto(file, file.lastModified || Date.now()); } catch { S.log.error = "Couldn't read that photo. Try again."; render(); }
    }
  });

  // ---------- render ----------
  async function render() {
    const r = route();
    if (r.name !== 'log') { stopStream(); if (S.log && !S.log.blob) S.log = null; }
    if (!S.me) { $app.innerHTML = authView(); return; }
    if (S.needsVerify) { $app.innerHTML = verifyView(); return; }
    if (r.name === 'welcome' || !S.packId) { $app.innerHTML = welcomeView(); return; }
    if (!S.pack) await loadPack();
    try {
      switch (r.name) {
        case 'log': $app.innerHTML = logView(); break;
        case 'feed':
          if (r.params.pack && Number(r.params.pack) !== S.packId && S.packs.find((p) => p.id === Number(r.params.pack))) { S.packId = Number(r.params.pack); S.feedLoaded = false; await loadPack(); }
          if (!S.feedLoaded) { await loadFeed(); S.feedLoaded = true; }
          $app.innerHTML = feedView(); break;
        case 'leaderboard':
          if (!S.board.rows) S.board.rows = (await api('GET', `/api/packs/${S.packId}/leaderboard?scope=${S.board.scope}`)).leaderboard;
          $app.innerHTML = leaderboardView(); break;
        case 'notifications':
          S.notifs = (await api('GET', '/api/notifications')).items;
          $app.innerHTML = notificationsView();
          if (S.unread) { await api('POST', '/api/notifications/read'); S.unread = 0; }
          break;
        case 'me': await refreshPushState(); $app.innerHTML = meView(); break;
        case 'admin':
          $app.innerHTML = adminView();
          S.metrics = await api('GET', '/api/admin/metrics');
          S.emailStatus = await api('GET', '/api/admin/email').catch(() => null);
          $app.innerHTML = adminView(); break;
        default: $app.innerHTML = homeView();
      }
    } catch (err) {
      if (err.status === 401) { S.me = null; $app.innerHTML = authView(); return; }
      if (err.needsVerification) { S.needsVerify = true; $app.innerHTML = verifyView(); return; }
      toast(err.message);
    }
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', async () => {
    const r = route();
    S.feedLoaded = false;
    if (['home', 'leaderboard'].includes(r.name) && S.me && S.packId) { S.board.rows = null; await loadPack().catch(() => {}); }
    render();
  });

  async function boot() {
    const r = route();
    const joinMatch = location.hash.match(/^#\/join\/([A-Za-z0-9]{6})/);
    const source = r.params.from || 'direct';
    try {
      await loadMe(source);
    } catch (err) {
      S.me = null;
      if (joinMatch) {
        try { S.invite = { code: joinMatch[1].toUpperCase(), ...(await api('GET', `/api/invite/${joinMatch[1]}`)) }; } catch { /* bad link */ }
      }
      return render();
    }
    if (joinMatch) {
      try { const { pack } = await api('POST', '/api/packs/join', { code: joinMatch[1] }); S.packId = pack.id; await loadMe(); toast(`🐾 Welcome to ${pack.name}!`); } catch (e) { toast(e.message); }
      history.replaceState(null, '', location.pathname + '#/');
    }
    S.pack = null;
    S.error = null;
    render();
  }

  if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.PawPact = { boot };
  boot();
})();
