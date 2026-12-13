-- The whole schema behind docs/API.md. Times are milliseconds since 1970 (UTC);
-- amounts are whole shannons (1 CKB = 100,000,000), so sums are exact. Tables are STRICT, so a fraction of a
-- shannon or a time written as text is refused instead of stored.

CREATE TABLE employers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  email TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(email) BETWEEN 3 AND 200),
  company TEXT NOT NULL CHECK (length(company) BETWEEN 1 AND 80),
  -- argon2id hash, never the password
  password_hash TEXT NOT NULL,
  -- Re-encoded image bytes; the API serves them at a versioned URL.
  logo BLOB,
  logo_type TEXT CHECK (logo_type IN ('image/png', 'image/jpeg', 'image/webp')),
  logo_version INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE sessions (
  -- SHA-256 of the cookie value, so a leaked database can't be used to log in.
  id_hash TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL REFERENCES employers (id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_by_employer ON sessions (employer_id);
CREATE INDEX sessions_by_expiry ON sessions (expires_at);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES employers (id),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  company TEXT NOT NULL CHECK (length(company) BETWEEN 1 AND 80),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 5000),
  location TEXT NOT NULL CHECK (length(location) BETWEEN 1 AND 80),
  field TEXT NOT NULL CHECK (field IN ('engineering', 'design', 'product', 'community', 'marketing', 'writing', 'operations')),
  type TEXT NOT NULL CHECK (type IN ('full_time', 'part_time', 'contract', 'internship')),
  workplace TEXT NOT NULL CHECK (workplace IN ('remote', 'hybrid', 'onsite')),
  -- Above 0 and at most 1,000 CKB.
  stake_shannons INTEGER NOT NULL CHECK (stake_shannons BETWEEN 1 AND 100000000000),
  stake_currency TEXT NOT NULL DEFAULT 'CKB' CHECK (stake_currency = 'CKB'),
  review_window_hours INTEGER NOT NULL CHECK (review_window_hours IN (24, 48, 72)),
  contact_required TEXT NOT NULL CHECK (contact_required IN ('email', 'telegram', 'both')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER
) STRICT;
CREATE INDEX jobs_open_newest ON jobs (status, created_at DESC);
CREATE INDEX jobs_by_owner ON jobs (owner_id, created_at DESC);

CREATE TABLE applications (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs (id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  email TEXT CHECK (email IS NULL OR length(email) BETWEEN 3 AND 120),
  telegram TEXT CHECK (telegram IS NULL OR length(telegram) BETWEEN 6 AND 33),
  cv_url TEXT NOT NULL CHECK (length(cv_url) BETWEEN 1 AND 500),
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 2000),
  status TEXT NOT NULL CHECK (status IN ('awaiting_stake', 'held', 'accepted', 'rejected', 'withdrawn', 'closed', 'expired', 'spam', 'abandoned')),
  stake_shannons INTEGER NOT NULL CHECK (stake_shannons > 0),
  stake_currency TEXT NOT NULL CHECK (stake_currency = 'CKB'),
  stake_state TEXT NOT NULL CHECK (stake_state IN ('unpaid', 'held', 'refunded', 'settled')),
  payment_hash TEXT NOT NULL UNIQUE,
  -- The hold invoice's secret, encrypted with a server key; needed only to settle spam.
  preimage_enc TEXT NOT NULL,
  invoice TEXT NOT NULL,
  invoice_expires_at INTEGER NOT NULL,
  -- SHA-256 of the applicant's tracking token, which only they hold.
  tracking_token_hash TEXT NOT NULL UNIQUE,
  review_deadline INTEGER,
  decision_reason TEXT CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- A stake is held exactly while the application is held; every other pairing is impossible.
  CHECK (
    (status = 'held' AND stake_state = 'held' AND review_deadline IS NOT NULL) OR
    (status IN ('awaiting_stake', 'abandoned') AND stake_state = 'unpaid') OR
    (status IN ('accepted', 'rejected', 'withdrawn', 'closed', 'expired') AND stake_state = 'refunded') OR
    (status = 'spam' AND stake_state = 'settled')
  ),
  CHECK (email IS NOT NULL OR telegram IS NOT NULL)
) STRICT;
CREATE INDEX applications_by_job ON applications (job_id, status, created_at DESC);
-- The watchers look for held stakes past their deadline and unpaid invoices past expiry.
CREATE INDEX applications_held_deadline ON applications (review_deadline) WHERE status = 'held';
CREATE INDEX applications_unpaid_expiry ON applications (invoice_expires_at) WHERE status = 'awaiting_stake';

CREATE TABLE spam_log (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES jobs (id),
  -- Copied at flag time, so the public log never needs to join back to an applicant.
  job_title TEXT NOT NULL,
  company TEXT NOT NULL,
  amount_shannons INTEGER NOT NULL CHECK (amount_shannons > 0),
  currency TEXT NOT NULL CHECK (currency = 'CKB'),
  payment_hash TEXT NOT NULL UNIQUE,
  flagged_at INTEGER NOT NULL,
  forward_tx_hash TEXT,
  forwarded_at INTEGER
) STRICT;
CREATE INDEX spam_log_newest ON spam_log (flagged_at DESC);
CREATE INDEX spam_log_by_job ON spam_log (job_id, flagged_at DESC);
CREATE INDEX spam_log_waiting ON spam_log (flagged_at) WHERE forward_tx_hash IS NULL;

-- The spam log is the public record of every stake kept, so the database itself keeps it honest: an entry is
-- never deleted, what was flagged never changes, and its transfer hash is set once and then stays.
CREATE TRIGGER spam_log_no_delete BEFORE DELETE ON spam_log
BEGIN
  SELECT RAISE(ABORT, 'spam log entries are permanent');
END;

CREATE TRIGGER spam_log_fixed BEFORE UPDATE ON spam_log
WHEN NEW.id IS NOT OLD.id OR NEW.job_id IS NOT OLD.job_id OR NEW.job_title IS NOT OLD.job_title
  OR NEW.company IS NOT OLD.company OR NEW.amount_shannons IS NOT OLD.amount_shannons OR NEW.currency IS NOT OLD.currency
  OR NEW.payment_hash IS NOT OLD.payment_hash OR NEW.flagged_at IS NOT OLD.flagged_at
BEGIN
  SELECT RAISE(ABORT, 'a spam log entry cannot be changed');
END;

CREATE TRIGGER spam_log_forward_once BEFORE UPDATE OF forward_tx_hash, forwarded_at ON spam_log
WHEN OLD.forward_tx_hash IS NOT NULL
  AND (NEW.forward_tx_hash IS NOT OLD.forward_tx_hash OR NEW.forwarded_at IS NOT OLD.forwarded_at)
BEGIN
  SELECT RAISE(ABORT, 'a spam log transfer is recorded once');
END;
