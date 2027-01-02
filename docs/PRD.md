# PRD: PawPact, a habit tracker you share with your friends

**TL;DR:** PawPact is a small web app where a group of friends agree on shared goals (for example "study 2 hours" or "go to the gym"), log each session with a photo as proof, and compete on a weekly leaderboard. Reminders nudge you before your day ends, and you get a notification when a friend checks in. The look is soft and playful, with two original mascots: Miso the cat and Biscuit the dog.

Status: v1.0, approved and built · Owner: Vaishali Sharma (PM) · Clickable prototype: see the link in the README.

## Overview

### Problem

Friends often promise each other "let's both study every day" or "gym 4 times a week" in a group chat. It works for a week, then fades:

- **No shared record.** Progress lives in scattered chat messages, so nobody can see who is on track.
- **Self-reporting is cheap.** Typing "done ✅" costs nothing, so the group stops trusting it and stops caring.
- **No pull to come back.** Nothing reminds you before the day is over, and you only notice a friend worked out if you scroll the chat.
- **No fun.** Generic habit apps are solo and clinical. There is no friendly competition and no personality.

### Goals

1. Let a friend group create shared goals and see everyone's progress in one place.
2. Make every check-in credible by requiring a photo taken at the moment of logging.
3. Create friendly competition with a weekly leaderboard and streaks.
4. Bring people back with a daily reminder and a notification when a friend checks in.
5. Feel cute and rewarding, so logging is something people want to do.

### Non-goals (v1)

- Native iOS or Android apps. v1 is a mobile-first web app that can be installed to the home screen.
- Automatic verification of photos with AI or step counters and wearables.
- Public or stranger groups. Groups are private and invite-only.
- Chat or comments. Emoji reactions only; the group keeps its existing chat app.

## Personas

| Persona | Who | What they need | Usage |
| --- | --- | --- | --- |
| Aanya, the organiser | Starts the group, sets the goals, nudges people | Create a group and goals in under 2 minutes, see who is slipping | Daily, plus a Sunday look at the week |
| Rohan, the competitor | Motivated by ranking | A leaderboard that updates the moment he logs, and streaks to protect | Several times a day |
| Meera, the drifter | Means well, forgets | A reminder before her day ends, and a nudge when friends log | Once a day when reminded |
| Kabir, the sceptic | Doesn't trust "done ✅" | Proof photos he can see, and a way to question a dodgy one | Checks the feed when notified |

## User journeys

### Journey 1: Aanya starts a pact (first use)

1. Aanya signs up with email and password, picks a mascot avatar (cat or dog, plus a colour) and a display name.
2. She taps **Create a pack**, names it "Exam Season Squad", and gets a 6-letter invite code and a share link.
3. She adds two goals from templates: **Study** (target: 2 sessions a day, 7 days a week) and **Gym or cardio** (target: 4 times a week).
4. She pastes the invite link in the WhatsApp group. Friends who open it sign up and land straight in the pack.

### Journey 2: Rohan logs a gym session with proof (daily core loop)

1. Rohan opens the app at the gym and taps the big **Log it** button.
2. He picks the goal "Gym or cardio". The camera opens in the app; gallery upload is not offered, so the photo is taken now.
3. He snaps a photo, adds an optional note ("leg day 🦵") and a duration, and taps **Post**.
4. The photo is compressed on his phone and uploaded with a timestamp. He earns 10 points, his streak flame goes from 5 to 6, and Biscuit does a little happy bounce.
5. The leaderboard updates and he moves from 3rd to 2nd.

### Journey 3: Meera gets reminded (retention)

1. Meera set her reminder for 8:00 pm. At 8:00 pm she hasn't logged Study today.
2. She gets a push notification: "Miso is waiting by your desk 🐱 You haven't logged Study today."
3. She taps it, the app opens on the **Log it** screen with Study already selected, and she logs a session.
4. If she had already logged, no reminder is sent.

### Journey 4: Kabir sees a friend check in and questions a proof (accountability)

1. Kabir gets a push: "Rohan just logged Gym 🐶 (+10)".
2. He opens the feed, sees the photo, and leaves a 🔥 reaction.
3. Later he sees a Study check-in whose photo is clearly a screenshot of a textbook. He taps **🤔 Sus?**.
4. When 2 or more pack members flag a check-in, it is marked "Under review": its points are held and the owner is notified to re-post or discuss. The pack can also clear it.

### Journey 5: Sunday leaderboard (competition)

1. On Sunday evening everyone opens the **Leaderboard** tab.
2. It shows this week's ranking by points, each person's streak, and completion % per goal.
3. At the week's end (Sunday 23:59, pack time zone) the winner gets a crown badge for the next week and the scores reset. The all-time table keeps running.

## Functional requirements

P0 is required for the first release; P1 follows soon after.

| ID | Area | Requirement | Acceptance criteria | Priority |
| --- | --- | --- | --- | --- |
| FR-1 | Accounts | Sign up and log in with email and password; sessions stay logged in for 30 days | Passwords are hashed (bcrypt); a wrong password shows a friendly error; logout works on every device | P0 |
| FR-1.2 | Accounts | Verify the email with a 6-digit one-time code before using the app | Code expires in 10 minutes, 5 tries max, a new code at most once a minute; codes are stored hashed; invite links still work after verifying | P0 |
| FR-1.1 | Accounts | Profile: display name, mascot avatar (cat or dog, colour), time zone, reminder time | Time zone is auto-detected and editable | P0 |
| FR-2 | Packs | Create a pack, get an invite code and link; join by code or link | Joining by link after sign-up lands the user in the pack; a pack holds up to 20 people | P0 |
| FR-2.1 | Packs | A user can belong to more than one pack | Pack switcher on the home screen | P1 |
| FR-3 | Goals | Pack owner creates shared goals: name, emoji, cadence (daily or N times a week), sessions per day, points per check-in | At least templates for Study, Gym, Run, Cardio, Read; goals can be archived, not deleted | P0 |
| FR-4 | Check-ins | Log a check-in against a goal with a photo, optional note and duration | A check-in without a photo cannot be posted | P0 |
| FR-4.1 | Proof | The photo must be taken with the camera at the time of logging | Phones open the camera directly; laptops use a live webcam snapshot; no gallery or file picker. Photos older than 15 minutes are rejected; the server checks the file is a real image, stamps the time and rejects files over 5 MB; photos are compressed to about 1280 px on the device | P0 |
| FR-4.2 | Proof | Limit check-ins to the goal's sessions per day | A 3rd study check-in on a "2 a day" goal is accepted but scores 0 points | P0 |
| FR-5 | Feed | Pack feed of check-ins, newest first, with photo, note, reactions | Loads 20 at a time; photos are only visible to pack members (signed or authenticated URLs) | P0 |
| FR-5.1 | Accountability | Any member can flag a check-in as "Sus?" | 2 flags from different members put it under review and hold its points; owner is notified | P1 |
| FR-6 | Leaderboard | Weekly leaderboard by points, with streaks and per-goal completion % | Updates within 5 seconds of a check-in; resets weekly in the pack's time zone; all-time tab | P0 |
| FR-6.1 | Streaks | A streak counts consecutive days (in the pack's time zone) with at least one verified check-in in the pack | A missed day resets to 0; today doesn't break the streak until it ends; +5 bonus points at every 7 days | P0 |
| FR-7 | Reminders | Daily reminder at the user's chosen time (default 8 PM) if they have not met today's target | Sent by email and push; never sent if already done; user can turn email or reminders off | P0 |
| FR-8 | Friend notifications | Notify pack members when someone checks in | Email, push and the in-app bell; users can mute per pack or turn off friend emails; at most 3 an hour per person | P0 |
| FR-8.1 | Notifications | In-app notification list for people who haven't allowed push | Unread count on the bell icon | P0 |
| FR-9 | Install | Installable as a home-screen app (PWA) | Required for push on iPhone (iOS 16.4+) | P0 |
| FR-10 | Delight | Mascot reactions: Miso and Biscuit celebrate check-ins, streak milestones and leaderboard wins | Animations are short (under 1.5 s) and respect "reduce motion" | P1 |

## Scoring rules

These are the definitions people will argue about, so they are written down.

- **Points per check-in:** set per goal (default 10). Only check-ins up to the goal's daily cap score.
- **Streak bonus:** +5 points each time a streak reaches a multiple of 7.
- **Flagged check-ins:** points are held while under review, then either restored or removed.
- **Week:** Monday 00:00 to Sunday 23:59 in the pack's time zone.
- **Tie-break:** higher completion %, then whoever reached the score first.

## Data model

| Table | Key fields |
| --- | --- |
| `users` | id, email, password_hash, display_name, avatar (cat or dog, colour), timezone, reminder_time, created_at |
| `packs` | id, name, invite_code, owner_id, timezone, created_at |
| `pack_members` | pack_id, user_id, role (owner or member), muted, joined_at |
| `goals` | id, pack_id, name, emoji, cadence (daily or weekly), target_per_period, max_per_day, points, archived |
| `checkins` | id, goal_id, user_id, photo_key, note, duration_min, points_awarded, status (ok, under_review, removed), created_at |
| `reactions` | checkin_id, user_id, emoji |
| `flags` | checkin_id, user_id, reason, created_at |
| `push_subscriptions` | id, user_id, endpoint, keys, created_at |
| `notifications` | id, user_id, type, payload, read_at, created_at |
| `events` | id, user_id, name, properties (JSON), created_at |

## Notifications design

| Trigger | Who gets it | Channel | Copy example |
| --- | --- | --- | --- |
| Friend checks in | Other pack members (not muted) | Push + bell | "Rohan just logged Gym 🐶 +10" |
| Daily reminder | Users who haven't met today's target | Push + bell | "Miso is waiting by your desk 🐱 Log your Study" |
| Check-in flagged | Owner of the check-in | Push + bell | "2 friends think your proof is sus 🤔" |
| Weekly winner | Whole pack | Push + bell | "👑 Aanya won the week with 180 points" |

Email goes through Brevo's transactional API (free: 300 a day), because Render's free plan blocks SMTP. A daily cap of 280 keeps it free, and sign-up codes are always sent first. Push uses the standard Web Push protocol (VAPID keys). A background job runs every 15 minutes to send reminders whose time has passed in each user's time zone.

## Architecture (proposed)

- **App:** Node.js with Express, server-rendered pages plus a small amount of vanilla JavaScript. One service.
- **Database:** PostgreSQL.
- **Photo storage:** a private Supabase Storage bucket (compressed photos, about 150 KB each).
- **Push:** Web Push via the `web-push` library; a service worker in the browser.
- **Jobs:** an authenticated `/api/cron` endpoint, called every 5 minutes by a free scheduler (cron-job.org), for reminders and the weekly reset.
- **Hosting:** Render free web service + Supabase free (Postgres and Storage). See below.

### Hosting decision: a $0 stack

The first choice was Railway (app, database and disk in one project), but its free trial had ended, and the budget is $0. Each free service has a gap, and the design covers it:

| Need | Service | Gap and how it's covered |
| --- | --- | --- |
| Run the app | Render (free) | Sleeps after 15 minutes idle → the scheduler wakes it every 5 minutes |
| Database | Supabase Postgres (free, 500 MB) | Pauses after a week of inactivity → the scheduled job touches it every 5 minutes |
| Photo storage | Supabase Storage (free, 1 GB) | Render has no disk on free → photos go to a private bucket |
| Reminders | cron-job.org (free) | Calls `/api/cron` with a secret key |
| Email | Brevo (free, 300 a day) | Render blocks SMTP on free → send over Brevo's HTTPS API |

Render's own free Postgres was ruled out because it's deleted 30 days after creation. If the budget allows later, Railway Hobby (about $5 a month) runs the same code with no scheduler.

## Success metrics

Every metric below can be computed with SQL from the tables in the data model plus the `events` table in the instrumentation plan, so the dashboard needs no outside analytics tool. Targets are for an 8-week pilot with 2 to 3 friend packs (about 15 people).

### North star

| Metric | Definition | Target |
| --- | --- | --- |
| **Weekly verified check-ins per active member** | Check-ins with status `ok` in the week ÷ members who opened the app that week | 5 or more by week 4 |

Why this one: it only goes up when people both show up and post real proof, which is the whole product. Raw sign-ups or app opens could rise while nobody actually studies or trains.

### Supporting metrics

| Area | Metric | Definition | Target |
| --- | --- | --- | --- |
| Activation | Day-1 activation | % of new members who post their first check-in within 24 hours of joining | 70% |
| Activation | Time to first check-in | Median minutes from sign-up to first posted check-in | Under 10 minutes |
| Engagement | Goal completion rate | Periods where the target was met ÷ periods a member was enrolled in the goal | 60% |
| Retention | Week-4 retention | % of members from week 1 who log on at least 4 days in week 4 | 50% |
| Retention | Median streak length | Median current streak across active members | 5 days |
| Reminders | Reminder conversion | % of reminders followed by a check-in within 2 hours | 30% |
| Social | Friend-notification pull | % of sessions started from tapping a friend's check-in notification | 25% |
| Social | Reactions per check-in | Average reactions on a check-in from other members | 1.5 |
| Pack health | Active packs | Packs where at least 3 members logged in the week | 100% of pilot packs |

## Guardrail metrics

Guardrails are the things that must **not** get worse while we push the success metrics up. Each one has a threshold; crossing it pauses the related feature or rollout until it is fixed.

| Guardrail | What it protects | Definition | Threshold (act if crossed) | Action |
| --- | --- | --- | --- | --- |
| Notification mute / opt-out rate | Users not being spammed | % of members who mute a pack or turn off push in a week | Over 15% | Cut friend-notification volume: batch into a digest after 3 per hour |
| Notifications per user per day | Notification fatigue | Median push notifications received per member per day | Over 8 | Batch and rate-limit |
| Flag (sus) rate | Trust in proofs | % of check-ins flagged at least once | Over 5% | Review proof rules; consider stricter capture |
| Wrongful flag rate | Fairness, no bullying | % of under-review check-ins that the pack later clears | Over 50% | Raise the flag threshold or limit flags per person per week |
| Proof upload failure rate | Logging must feel effortless | Failed photo uploads ÷ attempted uploads | Over 2% | Investigate compression and network retries |
| Time to log a check-in | Low friction | p75 seconds from tapping Log it to Posted | Over 45 seconds | Simplify the flow |
| p95 API latency | Snappy app | p95 response time for feed and check-in endpoints | Over 800 ms | Add indexes, cache leaderboard |
| Reminder delivery lateness | Reminders arrive on time | p95 minutes between scheduled time and sent time | Over 20 minutes | Check the job scheduler and app sleep |
| Leave-pack rate | Competition stays friendly | % of members who leave a pack in a week | Over 5% | Interview leavers; soften leaderboard (show "most improved") |
| Privacy incidents | Personal photos stay private | Any photo served to a non-member, or any data leak | 0, always | Stop the rollout, fix, tell users |
| Hosting cost | Free to run | Usage against the Render, Supabase and cron-job.org free plans | Any paid usage, or over 80% of a free limit | Compress harder, archive old photos |
| Storage per active member | Disk doesn't fill | MB of photos per member per month | Over 30 MB | Lower photo size |

## Instrumentation plan

An `events` table records product events so the metrics above are measurable from day one.

| Event | Properties | Feeds |
| --- | --- | --- |
| `signup_completed` | user_id, via_invite (bool) | Activation |
| `pack_joined` / `pack_left` | user_id, pack_id | Leave-pack rate |
| `checkin_started` | user_id, goal_id, source (home, reminder, friend_push) | Time to log, notification pull |
| `photo_upload_failed` | user_id, error, file_size | Upload failure rate |
| `checkin_posted` | user_id, goal_id, points, seconds_to_post | North star, time to log |
| `notification_sent` / `notification_opened` | user_id, type, scheduled_at, sent_at | Reminder conversion, lateness, notifications per day |
| `push_disabled` / `pack_muted` | user_id, pack_id | Mute rate |
| `checkin_flagged` / `flag_resolved` | checkin_id, by_user, outcome | Flag rate, wrongful flag rate |

An admin-only **Metrics** page in the app shows the north star, the supporting metrics and every guardrail with green, amber and red status.

## FDE lens: deploying this for a real "customer"

This section frames the build the way a Forward Deployed Engineer would run a deployment with a customer. Here the customer is a friend group, but the steps are the same ones used with an enterprise team.

| FDE practice | How it shows up in PawPact |
| --- | --- |
| **Discovery before building** | Short interviews with 5 to 6 friends on why past group-chat pacts failed; the 4 problems above come from that |
| **Translate pain into requirements with acceptance criteria** | Every FR has a testable acceptance criterion |
| **Design the data model first** | Tables are defined before any screen, and every metric is a query over them |
| **Configuration, not code changes** | Goals, cadences, points and reminder times are data the pack owner edits, so a new pack with new habits needs no deploy |
| **Environment and secrets management** | `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `CRON_SECRET` set in Render's environment, never in the repo; the session secret and push keys are generated on first start |
| **Observability** | Structured logs, a `/health` endpoint, the admin Metrics page and the guardrail thresholds above |
| **Pilot with exit criteria** | 8-week pilot, then decide to scale, iterate or stop using the north star and guardrails |
| **Feedback loop** | In-app "Send feedback" link and a weekly 10-minute check-in with the pack organiser |
| **Runbook** | Short doc for: app down, reminders not sending, storage full, a privacy complaint |

### Pilot rollout plan

| Phase | When | Who | Exit criteria |
| --- | --- | --- | --- |
| 0. Internal | Week 0 | Vaishali plus 1 friend | All P0 flows work on iPhone and Android; no P0 bugs |
| 1. First pack | Weeks 1 to 2 | 1 pack, about 5 people | Day-1 activation 70% or more; no guardrail red |
| 2. Expand | Weeks 3 to 8 | 2 to 3 packs, about 15 people | North star 5 or more by week 4; week-4 retention 50% or more |
| 3. Decide | Week 8 | Review | Scale, iterate on the weakest metric, or stop |

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| People reuse old photos | Camera-only capture on mobile, server timestamps, and friends can flag |
| Privacy of personal photos | Photos only visible to pack members; served through authenticated routes; delete on request |
| Push doesn't work on iPhone unless installed | Onboarding step that shows how to add to home screen; in-app bell as a fallback |
| Notification fatigue | Mute per pack; reminders only if the target isn't met |
| Storage fills up (1 GB free) | On-device compression (about 150 KB per photo); photos older than 90 days can be thumbnailed |

## Decisions on the open questions

1. **Laptop check-ins:** allowed, but only as a live webcam snapshot taken in the app. No file uploads, so the "proof taken right now" rule still holds for study sessions at a desk.
2. **Who resolves a flagged check-in:** the pack owner clears or removes it (they can't review their own). A pack vote is a possible v2 if the wrongful-flag guardrail goes red.
3. **Email reminders:** not in v1. Push plus the in-app bell; revisit if reminder conversion is low for people who never install the app.
