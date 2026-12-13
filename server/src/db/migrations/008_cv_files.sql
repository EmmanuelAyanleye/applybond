-- A CV uploaded with an application, for applicants without a link to give. Only the job's employer can download
-- it. Files of applications whose stake was never paid are deleted by the watcher.
CREATE TABLE cv_files (
  application_id TEXT PRIMARY KEY REFERENCES applications (id),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  type TEXT NOT NULL CHECK (type IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 5242880),
  data BLOB NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
