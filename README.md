# PawPact 🐾 a habit tracker you share with friends: PM / FDE case study

PawPact is a mobile-first web app where a group of friends sets shared goals (study, gym, running), **logs every session with a photo taken on the spot**, and competes on a weekly leaderboard. A daily reminder brings you back before the day ends, and you get a notification when a friend checks in. Two original mascots keep it cute: Miso the cat and Biscuit the dog.

**Live app:** [pawpact-hqgu.onrender.com](https://pawpact-hqgu.onrender.com) (free plan, so the first load after a quiet spell can take up to a minute) · **Clickable prototype:** [docs/prototype.html](docs/prototype.html) (open it in a browser, sample data) · **Full PRD:** [docs/PRD.md](docs/PRD.md)

<p>
<img src="docs/images/home.png" width="24%" alt="Home screen">
<img src="docs/images/log.png" width="24%" alt="Log a check-in">
<img src="docs/images/feed.png" width="24%" alt="Pack feed">
<img src="docs/images/leaderboard.png" width="24%" alt="Leaderboard">
</p>

## The problem

Friends often make a pact in a group chat ("let's all study every day"). It fades within a week because:

- **There's no shared record.** Progress is scattered across chat messages, so nobody can see who is on track.
- **Self-reporting is cheap.** Typing "done ✅" costs nothing, so the group stops trusting it.
- **Nothing pulls you back.** There's no reminder before the day ends, and you only notice a friend's workout if you scroll the chat.
- **It isn't fun.** Habit apps are solo and clinical, with no friendly competition.

## What I built

| # | Ask | How PawPact handles it |
| --- | --- | --- |
| 1 | Friends log in to the app | Email and password accounts, confirmed with a 6-digit code sent by email. Friends join a private "pack" (up to 20 people) through an invite link or a 6-letter code |
| 2 | Shared goals such as studying and gym | The pack owner sets goals from templates or custom ones: daily or N times a week, a daily scoring cap, and points |
| 3 | Keep everyone accountable | Pack feed with every proof photo. Friends react, or tap **🤔 Sus?** on a doubtful one. Two flags put the check-in under review and hold its points |
| 4 | Competition and leaderboards | Weekly leaderboard with a podium, streaks and goal completion %. Last week and all-time tabs. The winner gets a crown notification |
| 5 | Every log needs photo proof | No photo, no check-in. Phones open the camera directly, laptops take a live webcam shot, and gallery uploads are off. Photos older than 15 minutes are rejected |
| 6 | Reminders to log | A daily reminder by **email and push** at your chosen time (8 PM by default), sent **only if** you still have an unmet goal that day |
| 7 | Notifications when friends log | Email, push and an in-app bell, with email on/off switches, mute per pack, and a limit of 3 friend alerts an hour |
| 8 | Cute cat and dog look | Original pastel design with mascots drawn in SVG that react to your day: sleepy, normal, or celebrating |

## Key product decisions

- **Proof has to be fresh, not perfect.** AI photo checks would be slow, costly and easy to fool. Camera-only capture plus friends who can flag a doubtful photo gives most of the trust for very little friction. The real check is social.
- **Flags hold points; they don't delete them.** A wrongful flag shouldn't cost anyone their streak. The pack owner clears or removes the check-in, and "wrongful flag rate" is a guardrail, so the feature can't turn into bullying.
- **Daily caps on points.** Study scores up to 3 sessions a day, so you can't farm points by posting 10 times. Extra check-ins still show in the feed.
- **Streaks count days with any check-in in the pack.** That is simple to explain and hard to argue about. A +5 bonus every 7 days rewards consistency over volume.
- **Weekly reset.** Someone who joins late or has a bad week can still win next week. All-time scores live on a separate tab.
- **Reminders only when needed.** No nagging if you've already met the day's goals. That protects the notification fatigue guardrail.
- **Email as the dependable channel.** Browser push needs the right browser, permission prompts, and on iPhone an installed app, so many people never get it. Email reaches everyone, so it carries the sign-up code, reminders and friend check-ins, with push as a bonus.
- **A web app you can install, not a native app.** One codebase that works on every phone. iPhone push needs "Add to Home Screen", so the app explains how.

## Success metrics and guardrails

**North star:** *verified check-ins per active member per week* (target 5 or more by week 4). It only rises when people both show up and post real proof.

| Success metric | Target | Guardrail (must not get worse) | Act if |
| --- | --- | --- | --- |
| Day-1 activation (first check-in within 24h) | 70% | Mute or push opt-out rate | > 15% |
| Goal completion rate | 60% | Notifications per member per day | > 8 |
| Members logging 4+ days a week (week 4) | 50% | Check-ins flagged as sus | > 5% |
| Reminder conversion (check-in within 2h) | 30% | Wrongful flags (cleared on review) | > 50% |
| App opens from a friend's notification | 25% | Proof upload failure rate | > 2% |
| Reactions per check-in | 1.5 | p75 time to log a check-in | > 45 s |
| | | p95 API latency · reminder lateness | > 800 ms · > 20 min |
| | | Email send failures | > 5% |
| | | Hosting cost | any paid usage |
| | | Privacy incidents | > 0 |

Every metric is a SQL query over the app's own tables plus an `events` table. The **Metrics** page in the app (admin only) shows them live with green, amber and red status:

<img src="docs/images/metrics.png" width="32%" alt="Admin metrics page">

## FDE lens

I treated a friend group as a customer deployment:

- **Discovery first:** the 4 problems above came from asking why past group-chat pacts failed.
- **Data model before UI:** tables were defined first, and every metric is a query over them.
- **Configuration, not code:** goals, cadences, caps, points and reminder times are data the pack owner edits, so a new pack with new habits needs no deploy.
- **Secrets in the platform:** database and storage keys live in Render's environment variables, never in the repo. The session secret and push keys are generated on first start and stored in the database, and the photo bucket creates itself, so setup is three pasted values.
- **Designing around constraints:** a $0 budget meant a host that sleeps. Instead of paying, the reminder job became an authenticated endpoint that an external scheduler calls, which also keeps the free database from pausing.
- **Observability:** `/health` endpoint, structured events, the Metrics page and guardrail thresholds.
- **Pilot with exit criteria:** an 8-week rollout plan with go/no-go metrics (see the PRD).

## Architecture

![Architecture](docs/images/architecture.png)

| Part | Choice | Why |
| --- | --- | --- |
| Server | Node.js + Express | One small service, quick to read and explain |
| Database | PostgreSQL on Supabase (free) | Relational data (users, packs, check-ins); leaderboards and metrics are SQL |
| Photos | Supabase Storage (private bucket) | Free 1 GB; photos are compressed on the phone to about 150 KB, so it holds about 6,000 check-ins. A local disk or Railway volume also works |
| Front end | One HTML page with vanilla JavaScript and a service worker | No build step; installable as an app; works offline-ish |
| Email | Brevo transactional API (free: 300 a day) | Render's free plan blocks email (SMTP) ports, so email goes over Brevo's HTTPS API. A daily cap keeps it under the free limit, and sign-up codes take priority |
| Push | Web Push (VAPID) with the `web-push` library | Free, standard, no third-party service |
| Jobs | `/api/cron`, called every 5 minutes by cron-job.org (free) | Sends reminders and the weekly winner announcement. The call also wakes the free Render app and keeps the Supabase project active |
| Hosting | Render free web service | $0. Its limits (sleeps after 15 minutes idle, no disk, free database deleted after 30 days) are covered by Supabase for data and photos and an external scheduler that keeps it awake. The repo also runs on Railway (`railway.json`) if you prefer a paid always-on host |

Photos are private: the bucket isn't public, and photos are only served through an authenticated route that checks pack membership.

## Data model

`users` · `packs` · `pack_members` · `goals` · `checkins` · `reactions` · `flags` · `push_subscriptions` · `notifications` · `events` (see [src/schema.sql](src/schema.sql)).

## Run it locally

```bash
# needs Node 20+ and PostgreSQL
createdb pawpact
npm install                 # see .env.example for optional settings
DATABASE_URL=postgres://localhost:5432/pawpact npm start
# open http://localhost:3000
npm test                    # scoring rules unit tests
npm run build:prototype     # rebuilds docs/prototype.html from the real front end + sample data
```

## Deploy for free (Render + Supabase + cron-job.org)

See [HOW_IT_WAS_BUILT.md](HOW_IT_WAS_BUILT.md#part-4-deploying-for-free) for the step-by-step guide. In short: create a Supabase project and a Brevo account, deploy this repo on Render as a Blueprint (`render.yaml`) with `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `BREVO_API_KEY` and `EMAIL_FROM`, then point a cron-job.org job at `/api/cron?key=CRON_SECRET` every 5 minutes. Tables, the photo bucket, the session secret and push keys all set themselves up on first start.

## Project layout

```
src/server.js     API routes, auth, uploads, notifications
src/packs.js      leaderboard, streaks, week boundaries
src/scoring.js    points, caps, streak bonus (unit tested)
src/jobs.js       reminders and weekly winner (run via /api/cron)
src/storage.js    photo storage: Supabase Storage or local disk
src/email.js      sign-up codes and notification emails (Brevo API)
src/metrics.js    success metrics and guardrails
src/schema.sql    database tables
public/           the app: index.html, app.js, styles.css, mascots.js, sw.js
docs/             PRD, prototype, screenshots
```
