-- PawPact schema. Safe to run on every start (idempotent).

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  avatar_kind   TEXT NOT NULL DEFAULT 'cat' CHECK (avatar_kind IN ('cat', 'dog')),
  avatar_color  TEXT NOT NULL DEFAULT 'peach',
  timezone      TEXT NOT NULL DEFAULT 'UTC',
  reminder_time TIME,                      -- local time, NULL = reminders off
  last_reminded_on DATE,                   -- local date of the last reminder sent
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS packs (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  invite_code   TEXT NOT NULL UNIQUE,
  owner_id      INT NOT NULL REFERENCES users(id),
  timezone      TEXT NOT NULL DEFAULT 'UTC',
  last_winner_week DATE,                   -- Monday of the last week a winner was announced
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS pack_members (
  pack_id   INT NOT NULL REFERENCES packs(id) ON DELETE CASCADE,
  user_id   INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
  muted     BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (pack_id, user_id)
);

CREATE TABLE IF NOT EXISTS goals (
  id          SERIAL PRIMARY KEY,
  pack_id     INT NOT NULL REFERENCES packs(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  emoji       TEXT NOT NULL DEFAULT '⭐',
  cadence     TEXT NOT NULL DEFAULT 'daily' CHECK (cadence IN ('daily', 'weekly')),
  target_per_period INT NOT NULL DEFAULT 1 CHECK (target_per_period > 0),
  max_per_day INT NOT NULL DEFAULT 1 CHECK (max_per_day > 0),
  points      INT NOT NULL DEFAULT 10 CHECK (points >= 0),
  archived    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checkins (
  id             SERIAL PRIMARY KEY,
  goal_id        INT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  pack_id        INT NOT NULL REFERENCES packs(id) ON DELETE CASCADE,
  user_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_key      TEXT NOT NULL,
  note           TEXT,
  duration_min   INT,
  points_awarded INT NOT NULL DEFAULT 0,
  bonus_points   INT NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'under_review', 'removed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE checkins ADD COLUMN IF NOT EXISTS photo_bytes INT;
CREATE INDEX IF NOT EXISTS checkins_pack_created ON checkins (pack_id, created_at DESC);
CREATE INDEX IF NOT EXISTS checkins_user_created ON checkins (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reactions (
  checkin_id INT NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (checkin_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS flags (
  checkin_id  INT NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
  user_id     INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (checkin_id, user_id)
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT NOT NULL UNIQUE,
  keys       JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  payload    JSONB NOT NULL DEFAULT '{}',
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);

-- Product analytics: every metric in the PRD is a query over this table and the ones above.
CREATE TABLE IF NOT EXISTS events (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INT,
  name       TEXT NOT NULL,
  properties JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_name_created ON events (name, created_at);

-- Small key/value store, used to keep generated VAPID keys stable across restarts.
CREATE TABLE IF NOT EXISTS app_settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Email verification and email notification settings (added later; existing users count as verified)
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS otp_sent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_friends BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_reminders BOOLEAN NOT NULL DEFAULT true;
