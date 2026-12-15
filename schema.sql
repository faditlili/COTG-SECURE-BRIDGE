-- Schema read from the existing Cloudflare D1 database.
-- This file documents/recreates the schema; applying it to an existing DB is not required.
CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_seen TEXT
);

CREATE TABLE pairing_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  used INTEGER NOT NULL DEFAULT 0
);

-- Short-lived, single-use pairing tickets. Only the SHA-256 hash is stored.
CREATE TABLE pairing_tickets (
  token_hash TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  device_id TEXT
);

CREATE INDEX idx_pairing_tickets_expiry ON pairing_tickets(expires_at, used_at);

CREATE TABLE commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','leased','done','failed','expired')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  claimed_at TEXT,
  lease_token_hash TEXT,
  lease_expires_at TEXT,
  completed_at TEXT,
  result_json TEXT,
  error_text TEXT,
  FOREIGN KEY (device_id) REFERENCES devices(id)
);

CREATE INDEX idx_commands_queue ON commands(device_id, status, id);
CREATE INDEX idx_commands_lease ON commands(device_id, status, lease_expires_at, id);

CREATE TABLE oauth_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_oauth_attempts_expiry ON oauth_attempts(window_expires_at);

CREATE TABLE pairing_attempts (
  ip_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_pairing_attempts_expiry ON pairing_attempts(window_expires_at);

-- OAuth consent requests are stored by nonce hash and atomically consumed once.
CREATE TABLE oauth_consents (
  nonce_hash TEXT PRIMARY KEY,
  auth_query TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX idx_oauth_consents_expiry ON oauth_consents(expires_at, used_at);

INSERT INTO pairing_state (id, used)
VALUES (1, 0)
ON CONFLICT(id) DO NOTHING;
