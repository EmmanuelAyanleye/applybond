-- Short tracking links: a random 6-character code that stands for an application and its tracking token. The
-- code is as secret as the long link, so wrong guesses are capped (see routes/shortLinks.ts) and the token is
-- kept encrypted.
CREATE TABLE short_links (
  code TEXT PRIMARY KEY CHECK (length(code) = 6),
  application_id TEXT NOT NULL UNIQUE REFERENCES applications (id),
  token_enc TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
