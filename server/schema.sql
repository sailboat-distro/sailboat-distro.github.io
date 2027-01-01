-- Sailboat schema for Neon Postgres (or any PostgreSQL 14+).
-- server/index.js runs this file on every boot. All statements are safe to repeat.

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  name text NOT NULL,
  legal_name text NOT NULL DEFAULT '',
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  plan text NOT NULL DEFAULT 'free',
  country text NOT NULL DEFAULT 'United States',
  payout_method text NOT NULL DEFAULT 'PayPal',
  payout_email text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS releases (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL,
  submitted_at timestamptz,
  live_at timestamptz,
  taken_down_at timestamptz,
  data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS releases_user_idx ON releases(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS releases_submitted_idx ON releases(user_id, submitted_at) WHERE submitted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS payouts (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date date NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  method text NOT NULL,
  status text NOT NULL DEFAULT 'processing',
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS payouts_user_idx ON payouts(user_id, date DESC, id DESC);

CREATE TABLE IF NOT EXISTS payments (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan text NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount >= 0),
  status text NOT NULL DEFAULT 'pending',
  provider text NOT NULL DEFAULT 'demo',
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_user_idx ON payments(user_id, created_at DESC);
