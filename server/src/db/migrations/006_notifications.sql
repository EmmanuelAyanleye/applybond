-- When a stake was paid, so the employer can be told someone applied.
ALTER TABLE applications ADD COLUMN paid_at INTEGER;
CREATE INDEX applications_paid ON applications (job_id, paid_at) WHERE paid_at IS NOT NULL;

-- Notifications are new until the employer opens the list, or the job's review page, after they arrived.
ALTER TABLE employers ADD COLUMN notifications_seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN reviewed_at INTEGER NOT NULL DEFAULT 0;
