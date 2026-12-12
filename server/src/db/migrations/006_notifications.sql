-- When a stake was paid, so the employer can be told someone applied.
ALTER TABLE applications ADD COLUMN paid_at INTEGER;
CREATE INDEX applications_paid ON applications (job_id, paid_at) WHERE paid_at IS NOT NULL;

-- Notifications are new until the employer opens the list, or the job's review page, after they arrived.
ALTER TABLE employers ADD COLUMN notifications_seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE jobs ADD COLUMN reviewed_at INTEGER NOT NULL DEFAULT 0;

-- Stakes paid before this existed: a paid time worked out from the deadline (or the application time), and
-- every employer starts with them seen, so the bell begins at zero instead of a flood.
UPDATE applications SET paid_at = CASE
    WHEN review_deadline IS NOT NULL THEN review_deadline - COALESCE(window_hours, (SELECT review_window_hours FROM jobs WHERE jobs.id = applications.job_id)) * 3600000
    ELSE created_at
  END
  WHERE stake_state != 'unpaid' AND paid_at IS NULL;
UPDATE employers SET notifications_seen_at = CAST(unixepoch('subsec') * 1000 AS INTEGER);
