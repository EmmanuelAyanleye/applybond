-- Short tracking links: a random 12-character code that stands for an application and its tracking token. The
-- code is as secret as the long link, so it's long enough not to be guessed, and the token is kept encrypted.
CREATE TABLE short_links (
  code TEXT PRIMARY KEY CHECK (length(code) = 12),
  application_id TEXT NOT NULL UNIQUE REFERENCES applications (id),
  token_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
