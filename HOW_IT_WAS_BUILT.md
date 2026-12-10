# How PawPact was built and deployed

A step-by-step walkthrough of how this project went from an idea to a live app. It's written so you can redo it yourself and explain it in an interview.

The short version: **PRD with metrics first, then the data model, then a real app (Node.js + PostgreSQL) whose front end doubles as a clickable prototype, then GitHub and Railway.**

---

## Part 1: Product thinking (the PRD)

1. **Start from the pain, not the features.** The 8 requested features were turned into 4 problems: no shared record, self-reporting is cheap, nothing pulls you back, and it isn't fun. Every feature traces back to one of them.
2. **Name the personas.** The organiser, the competitor, the drifter and the sceptic each need something different: setup speed, a live ranking, reminders, and proof they can trust.
3. **Write user journeys.** One concrete story each ("Rohan opens the app at the gym, taps Log it, snaps a photo…"). Journeys become the demo script.
4. **Write requirements with acceptance criteria.** For example, FR-4: "a check-in without a photo cannot be posted". A requirement you can't test is a wish.
5. **Write down the rules people will argue about.** Points per check-in, the daily cap, what counts as a streak, when the week resets, the tie-break. A competitive feature needs rules everyone can read.
6. **Pick one north star metric.** *Verified check-ins per active member per week.* It only rises when people show up **and** post real proof. Sign-ups or app opens could rise while nobody studies.
7. **Add guardrails.** For every push on engagement, name what could break: notification fatigue, unfair flagging, slow uploads, privacy. Each guardrail has a threshold and an action if it's crossed.
8. **Plan the instrumentation.** List the events (`checkin_posted`, `reminder_sent`, `pack_muted`, …) so every metric can be measured from day one.

**Interview line:** *"I defined the north star and the guardrails before building, and added an `events` table so every metric in the PRD is a SQL query on the live app."*

---

## Part 2: The data model and the back end

### Step 1: Tables first

Before any screen, the tables were written in [`src/schema.sql`](src/schema.sql): `users`, `packs`, `pack_members`, `goals`, `checkins`, `reactions`, `flags`, `push_subscriptions`, `notifications`, `events`. The schema runs on every start with `CREATE TABLE IF NOT EXISTS`, so a fresh database sets itself up.

### Step 2: Choose simple tech

| Choice | Why |
| --- | --- |
| **Node.js + Express** | One small server that's easy to read. No framework magic to explain |
| **PostgreSQL** | Leaderboards, streaks and metrics are just SQL queries |
| **Sessions stored in Postgres** | Logins survive restarts; no extra service like Redis |
| **Photos on a disk volume** | The simplest private storage. Photos are compressed on the phone to about 150 KB, so 0.5 GB holds about 3,000 check-ins |
| **Web Push** | Free and standard. Works on Android, desktop, and iPhone (16.4+) once the app is added to the Home Screen |

### Step 3: Make the guardrails real in code

- **Photo proof:** `POST /api/checkins` refuses a request with no photo, checks the file's first bytes to make sure it's a real JPEG, PNG or WebP, caps size at 5 MB, and rejects photos taken more than 15 minutes ago.
- **Camera only:** on phones, the file input uses `capture="user"` or `capture="environment"`, so the camera opens instead of the gallery. On laptops, the app uses the webcam (`getUserMedia`) and takes a snapshot.
- **Private photos:** photos are never public files. `GET /api/photos/:id` checks that you belong to the pack first.
- **Fair scoring:** only the first `max_per_day` check-ins of a goal score each day ([`src/scoring.js`](src/scoring.js), unit tested).
- **Sus flags:** two flags from different friends move a check-in to `under_review`, which removes it from the leaderboard until the pack owner clears or removes it.
- **Notification fatigue:** each person gets at most 3 friend pushes an hour; the rest go to the in-app bell only. Reminders are skipped if you already met the day's goals.

### Step 4: Time zones

"Today" and "this week" depend on where you are. Reminders use each user's own time zone; streaks and leaderboards use the pack's time zone. Postgres does the conversion: `(created_at AT TIME ZONE 'Asia/Kolkata')::date`. One real bug was caught in testing: Chrome reports India as `Asia/Calcutta` (an old name), which Postgres doesn't know, so the server now maps old names to current ones.

### Step 5: Background jobs

[`src/jobs.js`](src/jobs.js) runs every 5 minutes inside the app. It sends due reminders and, once a week per pack, announces last week's winner. That's why the app must stay awake, which shaped the hosting choice.

### Step 6: Secrets that set themselves up

The session secret and the push (VAPID) keys are generated on first start and stored in the `app_settings` table, unless you set them as variables. Photos go to the Railway volume automatically through `RAILWAY_VOLUME_MOUNT_PATH`. Fewer manual steps means fewer ways to break a deploy.

---

## Part 3: The front end and the prototype

1. **One page, no framework.** [`public/app.js`](public/app.js) is a small single-page app with hash routes (`#/feed`, `#/leaderboard`). Each screen is a function that returns HTML.
2. **Original mascots in code.** Miso and Biscuit are drawn as SVG in [`public/mascots.js`](public/mascots.js), in 8 colours and 3 moods (sleepy, normal, happy). The home screen picks the mood from your progress that day.
3. **Design system.** Cream background, pastel tints, chunky rounded buttons with a pressed shadow, and the rounded Nunito font. The colours and shapes are original, not copied from any existing app.
4. **The prototype is the real app.** [`public/mock.js`](public/mock.js) is a fake API with the same routes and sample data. `npm run build:prototype` puts the real front end and the fake API into one file, [`docs/prototype.html`](docs/prototype.html), which opens in any browser. The prototype and the real app can never drift apart.
5. **Installable.** `manifest.json` and a service worker (`sw.js`) make it installable to the Home Screen and show push notifications.

### Testing

- `npm test` runs the scoring unit tests (streaks, caps, bonus, weekly target).
- An end-to-end run with a headless phone-sized browser covers sign-up, creating a pack, a friend joining by invite link, logging a check-in with a photo, the friend's notification, reactions, flags, leaderboard, settings and the Metrics page.

---

## Part 4: Deploying on Railway

### Why Railway and not Render

| Need | Railway | Render (free) |
| --- | --- | --- |
| App stays awake for reminders | Yes | Sleeps after 15 minutes idle; about a minute to wake |
| Database | Postgres in the same project | Free Postgres is deleted after 30 days |
| Disk for photos | Volume (0.5 GB free, 5 GB on Hobby) | No disk on free; files vanish on restart |
| Cost | $5 of free usage a month; Hobby is $5 a month | Free, with the limits above |

### Step 1: Create the GitHub repository

1. Go to [github.com/new](https://github.com/new), name it `pawpact`, set it to **Private**, and leave "Add a README" unticked.
2. Push the code (done from Claude's session for this project).

### Step 2: Create the Railway project

1. Go to [railway.com](https://railway.com) and click **Login** → **Continue with GitHub**. Approve access.
2. Click **New Project** → **Deploy from GitHub repo**. If `pawpact` isn't listed, click **Configure GitHub App** and give Railway access to the repo.
3. Pick **pawpact**. Railway starts building straight away. The first deploy will fail or crash because there's no database yet. That's expected.

### Step 3: Add the database

1. On the project canvas, click **Create** (or **+ New**) → **Database** → **PostgreSQL**.
2. Wait until it shows as active.

### Step 4: Add a volume for photos

1. Right-click the **pawpact** service on the canvas (or press `⌘K` / `Ctrl+K`) and choose **Attach volume** / **Create volume**.
2. Pick the **pawpact** service and set the mount path to `/data`.

### Step 5: Set the variables

1. Click the **pawpact** service → **Variables** → **New Variable**.
2. Add `DATABASE_URL` with the value `${{Postgres.DATABASE_URL}}`. Type it exactly like that: Railway replaces it with the real database address.
3. Add `NODE_ENV` with the value `production`.
4. Optional: add `ADMIN_EMAILS` with your email, so only you see the Metrics page. Otherwise the first person to sign up is the admin.
5. Click **Deploy** (or **Apply changes**) to redeploy.

### Step 6: Get a public link

1. In the service, open **Settings** → **Networking** → **Generate Domain**.
2. You get a link like `pawpact-production.up.railway.app`. Open it, and `/health` should show `{"ok":true,"db":"up"}`.

### Step 7: Try it on your phone

1. Open the link on your phone and sign up first (you become the admin).
2. Create a pack, then share the invite link with a friend.
3. On iPhone: tap Share → **Add to Home Screen**, open PawPact from the Home Screen, then go to **Me** → **Turn on** notifications.
4. Log a check-in and check that your friend gets the notification.

### Step 8: Keep an eye on it

- **Railway → Observability / Logs** shows server logs and errors.
- **Railway → Usage** shows what you're spending against the $5.
- **PawPact → Me → Metrics dashboard** shows the success metrics and guardrails.

---

## How to change something yourself

| You want to… | Change this |
| --- | --- |
| Change colours or spacing | `public/styles.css` (colours are at the top) |
| Change a mascot | `public/mascots.js` |
| Change goal templates | `GOAL_TEMPLATES` in `src/server.js` |
| Change the points or streak bonus | `src/scoring.js` (and update the tests) |
| Change reminder wording | `CATS` in `src/jobs.js` |
| Change a guardrail threshold | `src/metrics.js` |
| Update the prototype after a front-end change | `npm run build:prototype` |

Push to GitHub and Railway redeploys on its own.

---

## Questions you might get in an interview

**Why photo proof instead of AI verification?** Trust in a friend group is social. Camera-only capture plus friends who can flag a photo gets most of the trust at almost no cost or friction. AI checks would be slow and expensive and are easy to fool with a screenshot. I'd add them only if the "sus" rate guardrail went red.

**What is your north star and why?** Verified check-ins per active member per week. It captures both engagement and integrity. A count of app opens would reward notification spam.

**Which guardrail worries you most?** Notification fatigue. Friend notifications drive return visits, but too many lead to muting, which kills the loop. That's why there's a cap of 3 friend pushes an hour, reminders only when needed, mute per pack, and a mute-rate guardrail at 15%.

**How would you scale this?** Move photos to object storage (S3 or Cloudflare R2) with signed URLs, move jobs to a separate worker with a queue, cache leaderboards, and add a native app if iPhone push adoption stays low.

**What did you learn from testing?** A real bug came from browser time zone names (`Asia/Calcutta`) that the database didn't recognise. In an FDE role, it's exactly the kind of environment detail that breaks a customer deployment, so the fix was a normalisation layer, not a one-off patch.

**How is it FDE work if it's a consumer app?** I treated the friend group as a customer: discovery, a configurable product instead of custom code, secrets and environment setup, observability, a pilot with exit criteria, and a runbook for when things break.
