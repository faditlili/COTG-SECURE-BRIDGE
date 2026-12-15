-- Additive migration: replace the global one-use pairing flag with
-- short-lived, per-device, single-use ticket records.
CREATE TABLE IF NOT EXISTS pairing_tickets (
  token_hash TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  device_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_pairing_tickets_expiry
  ON pairing_tickets(expires_at, used_at);
