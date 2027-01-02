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
CREATE UNIQUE INDEX IF NOT EXISTS releases_user_external_id ON releases(user_id, (data->>'externalId')) WHERE COALESCE(data->>'externalId', '') <> '';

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
  provider text NOT NULL DEFAULT 'manual',
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS payments_user_idx ON payments(user_id, created_at DESC);

-- Staff flag for the admin area. Safe to run on existing databases.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_staff boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS payout_details text NOT NULL DEFAULT '';

-- Admin-only data for releases: distribution status override and internal notes.
CREATE TABLE IF NOT EXISTS release_admin (
  release_id text PRIMARY KEY REFERENCES releases(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  updated_by text NOT NULL DEFAULT '',
  updated_by_email text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Per-store delivery status set by staff.
CREATE TABLE IF NOT EXISTS release_store_delivery (
  release_id text NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  store text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  updated_by text NOT NULL DEFAULT '',
  updated_by_email text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, store)
);

-- History of admin changes, one list per release.
CREATE TABLE IF NOT EXISTS admin_history (
  id text PRIMARY KEY,
  release_id text REFERENCES releases(id) ON DELETE CASCADE,
  actor_id text NOT NULL DEFAULT '',
  actor_name text NOT NULL DEFAULT '',
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_history_release_idx ON admin_history(release_id, created_at DESC);

-- Monthly artist earnings per release, entered by staff.
CREATE TABLE IF NOT EXISTS release_earnings (
  release_id text NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  month text NOT NULL,
  amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  updated_by text NOT NULL DEFAULT '',
  updated_by_email text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (release_id, month)
);

-- Smart link pre-saves (one row per email and release).
CREATE TABLE IF NOT EXISTS presaves (
  id text PRIMARY KEY,
  release_id text NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (release_id, email)
);
CREATE INDEX IF NOT EXISTS presaves_release_idx ON presaves(release_id);

-- Link a history row to a payout request when it is not about a release.
ALTER TABLE admin_history ADD COLUMN IF NOT EXISTS payout_id text;
CREATE INDEX IF NOT EXISTS admin_history_payout_idx ON admin_history(payout_id, created_at DESC);

-- Staff settings (for example the Discord webhook URL).
CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL DEFAULT '',
  updated_by text NOT NULL DEFAULT '',
  updated_by_email text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Promo requests from artists (playlist pitch, sped-up edit, cover artwork, other).
CREATE TABLE IF NOT EXISTS promo_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  release_id text REFERENCES releases(id) ON DELETE SET NULL,
  type text NOT NULL,
  note text NOT NULL DEFAULT '',
  budget numeric(12, 2) NOT NULL DEFAULT 0 CHECK (budget >= 0),
  status text NOT NULL DEFAULT 'new',
  staff_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS promo_requests_created_idx ON promo_requests(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS promo_requests_user_idx ON promo_requests(user_id, created_at DESC);

-- Plan requests: an artist asks for a paid plan, staff activate it after payment.
CREATE TABLE IF NOT EXISTS plan_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS plan_requests_created_idx ON plan_requests(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS plan_requests_user_idx ON plan_requests(user_id, created_at DESC);

-- Plan expiry, the earlier plan to return to, and the last upgrade nudge.
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_base_plan text NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS nudge_sent_at timestamptz;

-- Account rewards: free plan upgrade, bonus month or discount code.
CREATE TABLE IF NOT EXISTS account_rewards (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  plan text NOT NULL DEFAULT '',
  base_plan text NOT NULL DEFAULT '',
  expires_at timestamptz,
  discount_code text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  expired_at timestamptz,
  created_by text NOT NULL DEFAULT '',
  created_by_email text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS account_rewards_user_idx ON account_rewards(user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS account_rewards_active_idx ON account_rewards(status, expires_at);

-- Staff email sends from the Email tab: one row per send or test send.
CREATE TABLE IF NOT EXISTS email_log (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  staff_id text NOT NULL DEFAULT '',
  staff_name text NOT NULL DEFAULT '',
  staff_email text NOT NULL DEFAULT '',
  subject text NOT NULL DEFAULT '',
  recipient_count integer NOT NULL DEFAULT 0,
  mode text NOT NULL DEFAULT 'custom',
  template text NOT NULL DEFAULT '',
  is_test boolean NOT NULL DEFAULT false,
  recipients jsonb NOT NULL DEFAULT '[]'::jsonb,
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  skipped_count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS email_log_created_idx ON email_log(created_at DESC, id DESC);

-- Staff email drafts and scheduled sends. One row per draft or scheduled custom email.
CREATE TABLE IF NOT EXISTS email_schedules (
  id text PRIMARY KEY,
  status text NOT NULL DEFAULT 'draft',
  subject text NOT NULL DEFAULT '',
  preheader text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  button_text text NOT NULL DEFAULT '',
  button_url text NOT NULL DEFAULT '',
  reply_to text NOT NULL DEFAULT '',
  recipient_mode text NOT NULL DEFAULT 'one',
  recipient_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  recipients jsonb NOT NULL DEFAULT '[]'::jsonb,
  scheduled_at timestamptz,
  created_by text NOT NULL DEFAULT '',
  created_by_email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  error text NOT NULL DEFAULT '',
  log_id text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS email_schedules_due_idx ON email_schedules(status, scheduled_at);

-- Signup follow-up sequence: which steps were sent to which user.
CREATE TABLE IF NOT EXISTS email_sequence (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  step integer NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, step)
);

-- Staff overrides for built-in automatic templates. An empty row means use the default from code.
CREATE TABLE IF NOT EXISTS email_templates (
  key text PRIMARY KEY,
  subject text NOT NULL DEFAULT '',
  preheader text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  button_text text NOT NULL DEFAULT '',
  button_label text NOT NULL DEFAULT '',
  button_link text NOT NULL DEFAULT '',
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per outgoing message id so delivery events can be linked to a log row.
CREATE TABLE IF NOT EXISTS email_messages (
  message_id text PRIMARY KEY,
  log_id text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_messages_log_idx ON email_messages(log_id);

-- Delivery events from the Brevo transactional webhook.
CREATE TABLE IF NOT EXISTS email_events (
  id text PRIMARY KEY,
  log_id text NOT NULL DEFAULT '',
  message_id text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  event text NOT NULL,
  occurred_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_events_log_idx ON email_events(log_id);
CREATE INDEX IF NOT EXISTS email_events_message_idx ON email_events(message_id);

-- Do-not-mail list: hard bounce, spam complaint or unsubscribe.
CREATE TABLE IF NOT EXISTS email_suppression (
  email text PRIMARY KEY,
  reason text NOT NULL DEFAULT 'unsubscribe',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One-off markers such as plan expiry warnings and win-back mails.
CREATE TABLE IF NOT EXISTS email_once (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  date text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, date)
);

-- Outbox queue: small batches, daily cap.
CREATE TABLE IF NOT EXISTS email_queue (
  id text PRIMARY KEY,
  log_id text NOT NULL DEFAULT '',
  to_email text NOT NULL,
  subject text NOT NULL DEFAULT '',
  text text NOT NULL DEFAULT '',
  html text NOT NULL DEFAULT '',
  reply_to text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  failed_at timestamptz,
  error text NOT NULL DEFAULT '',
  message_id text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS email_queue_pending_idx ON email_queue(sent_at, failed_at, created_at);

-- Newer email log columns and presave send marker. Safe to run on existing databases.
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS queued_count integer NOT NULL DEFAULT 0;
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS reply_to text NOT NULL DEFAULT '';
ALTER TABLE presaves ADD COLUMN IF NOT EXISTS sent_at timestamptz;
