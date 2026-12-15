-- Rate limit failed device pairing codes by a one-way IP hash.
-- The Worker increments attempts with an atomic upsert.
CREATE TABLE IF NOT EXISTS pairing_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pairing_attempts_expiry
  ON pairing_attempts(window_expires_at);
