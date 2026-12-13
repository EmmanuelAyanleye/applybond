-- The review window the applicant saw when applying. Their deadline uses it, even if the job changes later.
ALTER TABLE applications ADD COLUMN window_hours INTEGER CHECK (window_hours IS NULL OR window_hours IN (24, 48, 72));
