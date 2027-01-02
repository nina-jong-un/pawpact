# How PawPact was built and deployed

A step-by-step walkthrough of how this project went from an idea to a live app. It's written so you can redo it yourself and explain it in an interview.

The short version: **PRD with metrics first, then the data model, then a real app (Node.js + PostgreSQL) whose front end doubles as a clickable prototype, then GitHub and a $0 hosting setup: Render + Supabase + cron-job.org.**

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
| **Photos in Supabase Storage** | A private bucket on Supabase's free plan (1 GB). Photos are compressed on the phone to about 150 KB, so it holds about 6,000 check-ins. [`src/storage.js`](src/storage.js) can also use a local disk |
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

[`src/jobs.js`](src/jobs.js) sends due reminders and, once a week per pack, announces last week's winner. Render's free plan puts the app to sleep after 15 minutes without visitors, so an in-app timer alone would miss reminders. Instead, a free scheduler (cron-job.org) calls `/api/cron?key=…` every 5 minutes. That wakes the app, runs the jobs, and keeps Supabase from pausing the database for inactivity. Each reminder is "claimed" with a single SQL update, so two runs at the same moment can never send it twice.

### Step 6: Secrets that set themselves up

The session secret and the push (VAPID) keys are generated on first start and stored in the `app_settings` table, unless you set them as variables. The private photo bucket is created on first start too, and SSL turns on automatically for a Supabase database. Fewer manual steps means fewer ways to break a deploy.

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

## Part 4: Deploying for free

### Why this setup

The first plan was Railway (app, database and disk in one place), but its free trial had ended. Rather than pay, the app was adapted to free services, each covering another's gap:

| Piece | Service (free plan) | Its limit, and how it's handled |
| --- | --- | --- |
| App | **Render** web service | Sleeps after 15 minutes idle and has no disk → photos go to Supabase, and the scheduler wakes it |
| Database | **Supabase** Postgres (500 MB) | Pauses after a week without activity → the scheduler touches it every 5 minutes |
| Photos | **Supabase** Storage (1 GB, private bucket) | Plenty at about 150 KB a photo |
| Reminders | **cron-job.org** | Calls `/api/cron` every 5 minutes |
| Email | **Brevo** (300 emails a day) | Render's free plan blocks SMTP → send through Brevo's HTTPS API instead |

Render's free database wasn't used because it's deleted after 30 days. One trade-off to mention in interviews: Render gives 750 free hours a month and one always-awake service uses about 744, so this setup has room for one app.

### Step 1: Create the GitHub repository

1. Go to [github.com/new](https://github.com/new), name it `pawpact`, and leave "Add a README" unticked.
2. Push the code (done from Claude's session for this project).

### Step 2: Create the Supabase project (database + photo storage)

1. Go to [supabase.com](https://supabase.com) → **Start your project** → sign in with GitHub.
2. Click **New project**. Name it `pawpact`, click **Generate a password** and **copy it somewhere safe**, and pick **Singapore** as the region (click "Need a specific region?"), the same region the app runs in on Render. Click **Create new project** and wait about 2 minutes.
3. Copy the **database connection string**: click **Connect** at the top of the project → **Connection string** → under **Session pooler**, copy the string. It looks like `postgresql://postgres.abcd…:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`. Replace `[YOUR-PASSWORD]` with the password from step 2 (no square brackets). Use the **Session pooler**, not "Direct connection": Render can't reach the direct one.
4. Copy the **Project URL**: **Project Settings** → **Data API** (or the **Connect** dialog). It looks like `https://abcd….supabase.co`.
5. Copy the **secret key**: **Project Settings** → **API Keys** → under **Secret keys**, reveal and copy the key that starts with `sb_secret_`. Never share it or put it in GitHub.

You don't need to create tables or a storage bucket. The app does both on its first start.

### Step 2b: Create a Brevo account (email)

PawPact emails sign-up codes, friend check-ins and the daily reminder. Browser push alone proved unreliable (it needs permission prompts, a running browser, and on iPhone an installed app), so email is the dependable channel.

1. Go to [brevo.com](https://www.brevo.com) → **Sign up free** and confirm your email. If it asks about your business, any simple answers are fine.
2. Verify your sender address: **Settings** (or your name, top right) → **Senders, Domains & Dedicated IPs** → **Senders** → **Add a sender**. Enter `PawPact` as the name and your email (for example your Gmail), then click the link Brevo emails you.
3. Create an API key: **SMTP & API** → **API Keys** → **Generate a new API key**. Name it `pawpact` and copy the key (starts with `xkeysib-`). Keep it private.

### Step 3: Deploy the app on Render

1. Go to [render.com](https://render.com) → **Get Started** → sign up with GitHub.
2. Click **New** → **Blueprint**. Connect GitHub if asked, and give Render access to the `pawpact` repo.
3. Pick **pawpact**. Render reads `render.yaml` and asks for three values. Paste them in:
   - `DATABASE_URL`: the Session pooler string from Step 2.3, with your password in it
   - `SUPABASE_URL`: the Project URL from Step 2.4
   - `SUPABASE_SECRET_KEY`: the `sb_secret_…` key from Step 2.5
   - `BREVO_API_KEY`: the `xkeysib-…` key from Step 2b
   - `EMAIL_FROM`: the sender email you verified in Brevo
4. Click **Apply** (or **Deploy Blueprint**). The first build takes 2 to 4 minutes.
5. Open the service. Your link is at the top, like `https://pawpact-xxxx.onrender.com`. Visiting `/health` should show `{"ok":true,"db":"up"}`.
6. In the service's **Environment** tab, copy the value of `CRON_SECRET` (Render made it for you). You need it in the next step.

### Step 4: Set up reminders with cron-job.org

1. Go to [cron-job.org](https://cron-job.org) → **Sign up** (free) and confirm your email.
2. Click **Create cronjob**.
3. Title: `PawPact jobs`. URL: `https://YOUR-APP.onrender.com/api/cron?key=YOUR_CRON_SECRET` (use your own link and the secret from Step 3.6).
4. Schedule: **Every 5 minutes**. Click **Create**.
5. After a few minutes, the job's history should show successful runs (status 200).

### Step 5: Try it on your phone

1. Open the link on your phone and sign up first (the first person to sign up is the admin).
2. Create a pack, then share the invite link with a friend.
3. On iPhone: tap Share → **Add to Home Screen**, open PawPact from the Home Screen, then go to **Me** → **Turn on** notifications.
4. Log a check-in and check that your friend gets the notification.

### Step 6: Keep an eye on it

- **Render → Logs** shows server logs and errors. **Render → Metrics** shows response times.
- **Supabase → Storage → proofs** shows the photos. **Table Editor** shows the data. **Usage** shows how much of the free plan you've used.
- **cron-job.org → History** shows whether the jobs are running.
- **PawPact → Me → Metrics dashboard** shows the success metrics and guardrails.

### Alternative: Railway

If you later pay for Railway Hobby (about $5 a month), the same code runs there with no changes: deploy from GitHub, add PostgreSQL, attach a volume at `/data`, and set `DATABASE_URL=${{Postgres.DATABASE_URL}}`. The app stays awake on its own there, so no scheduler is needed.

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

**How would you scale this?** Serve photos straight from storage with signed URLs instead of through the app, move jobs to a proper worker with a queue, cache leaderboards, and add a native app if iPhone push adoption stays low.

**What did you learn from testing?** A real bug came from browser time zone names (`Asia/Calcutta`) that the database didn't recognise. In an FDE role, it's exactly the kind of environment detail that breaks a customer deployment, so the fix was a normalisation layer, not a one-off patch.

**Why add email when you had push?** Push looked done in testing but failed for real users: it needs a permission prompt, a running browser, and on iPhone an installed web app. Email reaches everyone. That's a good example of testing with real users beating testing on my own machine. I also added an email verification code at sign-up, which keeps fake accounts out of packs.

**Why not pay $5 for one host?** I could have, but working within a $0 budget is a realistic constraint. Each free service has a gap (sleeping, no disk, database pausing), and the design covers each gap with another service. Explaining those trade-offs is part of the job.

**How is it FDE work if it's a consumer app?** I treated the friend group as a customer: discovery, a configurable product instead of custom code, secrets and environment setup, observability, a pilot with exit criteria, and a runbook for when things break.
