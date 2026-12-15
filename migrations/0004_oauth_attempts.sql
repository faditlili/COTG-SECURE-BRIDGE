-- Store owner-code failure counters by a one-way IP hash.
-- Upserts in the Worker increment attempts atomically under concurrent requests.
CREATE TABLE IF NOT EXISTS oauth_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_oauth_attempts_expiry
  ON oauth_attempts(window_expires_at);
