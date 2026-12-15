-- Add per-attempt lease capabilities and bounded lease renewal.
-- Existing in-flight leases are allowed to expire with their original command;
-- they are not reassigned immediately during protocol cutover.
ALTER TABLE commands ADD COLUMN lease_token_hash TEXT;
ALTER TABLE commands ADD COLUMN lease_expires_at TEXT;

UPDATE commands
SET lease_expires_at = expires_at
WHERE status = 'leased' AND lease_expires_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_commands_lease
  ON commands(device_id, status, lease_expires_at, id);
