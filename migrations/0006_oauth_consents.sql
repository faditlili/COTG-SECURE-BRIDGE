-- Store short-lived OAuth consent requests by nonce hash.
-- The Worker consumes each nonce with one conditional UPDATE ... RETURNING.
CREATE TABLE IF NOT EXISTS oauth_consents (
  nonce_hash TEXT PRIMARY KEY,
  auth_query TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_oauth_consents_expiry
  ON oauth_consents(expires_at, used_at);
