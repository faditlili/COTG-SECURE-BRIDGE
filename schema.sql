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
  completed_at TEXT,
  result_json TEXT,
  error_text TEXT,
  FOREIGN KEY (device_id) REFERENCES devices(id)
);

CREATE INDEX idx_commands_queue ON commands(device_id, status, id);

INSERT INTO pairing_state (id, used)
VALUES (1, 0)
ON CONFLICT(id) DO NOTHING;
