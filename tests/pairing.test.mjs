import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("Worker issues hashed, expiring pairing tickets and atomically consumes each once", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /url\.pathname === "\/pairing-ticket"/);
  assert.match(worker, /INSERT INTO pairing_tickets \(token_hash,device_name,created_at,expires_at\)/);
  assert.match(worker, /digest\(ticket\)/);
  assert.match(worker, /10 \* 60 \* 1000/);
  assert.match(worker, /UPDATE pairing_tickets SET used_at=\?,device_id=\? WHERE token_hash=\? AND used_at IS NULL AND expires_at>\?/);
  assert.match(worker, /pairing_ticket_invalid_expired_or_used/);
  assert.doesNotMatch(worker, /UPDATE pairing_state SET used=1/);
});

test("both Android clients mint a ticket before consuming it", async () => {
  const app = await read("android/app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await read("android/plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");
  for (const source of [app, plugin]) {
    assert.match(source, /"\/pairing-ticket"/);
    assert.match(source, /"\/pair"/);
    assert.match(source, /"pairing_ticket"/);
    assert.match(source, /\^\[a-f0-9\]\{64\}\$/);
  }
});

test("D1 migration adds a per-ticket table without modifying existing device or command rows", async () => {
  const migration = await read("migrations/0002_pairing_tickets.sql");
  assert.match(migration, /CREATE TABLE IF NOT EXISTS pairing_tickets/);
  assert.match(migration, /token_hash TEXT PRIMARY KEY/);
  assert.match(migration, /expires_at TEXT NOT NULL/);
  assert.match(migration, /used_at TEXT/);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS idx_pairing_tickets_expiry/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM|ALTER TABLE devices|ALTER TABLE commands/i);
});

test("Worker rejects oversized or malformed JSON bodies before parsing endpoint payloads", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /async function readJsonBody\(request, maxBytes\)/);
  assert.match(worker, /readJsonBody\(request, 64 \* 1024\)/);
  assert.match(worker, /readJsonBody\(request, 2048\)/);
  assert.match(worker, /readJsonBody\(request, 1024\)/);
  assert.match(worker, /readJsonBody\(request, 128 \* 1024\)/);
  assert.match(worker, /TextDecoder\("utf-8", \{ fatal: true \}\)/);
  assert.match(worker, /request_too_large/);
});

test("pairing tickets remain separate from the owner code and have bounded lifetimes", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /pairing_ticket: ticket/);
  assert.match(worker, /digest\(ticket\)/);
  assert.match(worker, /10 \* 60 \* 1000/);
  assert.doesNotMatch(worker, /INSERT INTO pairing_tickets[^\n]*PAIRING_CODE/);
});

test("Content-Length guard parses decimal byte counts", async () => {
  const worker = await read("worker.js");
  assert.ok(worker.includes('if (/^\\d+$/.test(declaredLength || "")'));
  assert.ok(worker.includes("Number(declaredLength) > maxBytes"));
});

test("device and MCP endpoints answer CORS preflight requests", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /async function handleMcp\(request, env, authProps, auth\) \{\s*if \(request\.method === "OPTIONS"\)/);
  assert.match(worker, /async function handleDeviceApi\(request, env\) \{\s*if \(request\.method === "OPTIONS"\)/);
});

test("command leases are attempt-scoped, renewable, and required for completion", async () => {
  const worker = await read("worker.js");
  const schema = await read("schema.sql");
  const migration = await read("migrations/0003_command_leases.sql");
  const app = await read("android/app/src/main/java/com/cotg/securebridge/MainActivity.kt");
  const plugin = await read("android/plugin/src/main/java/com/cotg/securebridge/PluginWorkerBridge.kt");

  assert.match(worker, /lease_token_hash/);
  assert.match(worker, /lease_expires_at<=\?/);
  assert.match(worker, /url\.pathname === "\/heartbeat"/);
  assert.match(worker, /lease_token_hash=\?/);
  assert.match(worker, /lease_expires_at=MIN\(expires_at,\?\)/);
  assert.match(worker, /lease_token: leaseToken/);
  assert.match(schema, /lease_token_hash TEXT/);
  assert.match(schema, /lease_expires_at TEXT/);
  assert.match(migration, /ALTER TABLE commands ADD COLUMN lease_token_hash TEXT/);
  assert.match(migration, /ALTER TABLE commands ADD COLUMN lease_expires_at TEXT/);
  assert.match(app, /"\/heartbeat"/);
  assert.match(app, /"lease_token",leaseToken/);
  assert.match(plugin, /"\/heartbeat"/);
  assert.match(plugin, /"lease_token", leaseToken/);
});

test("lease migration does not delete command history", async () => {
  const migration = await read("migrations/0003_command_leases.sql");
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM|TRUNCATE/i);
});

test("owner-code rate limiting reserves attempts atomically before validating the code", async () => {
  const worker = await read("worker.js");
  const schema = await read("schema.sql");
  const migration = await read("migrations/0004_oauth_attempts.sql");
  assert.doesNotMatch(worker, /SELECT attempts,window_expires_at FROM oauth_attempts WHERE ip_hash=/);
  assert.match(worker, /ON CONFLICT\(ip_hash\) DO UPDATE SET/);
  assert.match(worker, /oauth_attempts\.attempts\+1/);
  assert.match(worker, /updated_at=excluded\.updated_at RETURNING attempts/);
  assert.match(worker, /oauthAttempt\.attempts > 5/);
  assert.match(worker, /await digest\(ip\)/);
  assert.match(schema, /CREATE TABLE oauth_attempts/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS oauth_attempts/);
  assert.match(migration, /ip_hash TEXT PRIMARY KEY/);
});

test("OAuth consent forms are content-type checked and bounded", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /async function readFormBody\(request, maxBytes\)/);
  assert.match(worker, /readFormBody\(request, 8192\)/);
  assert.match(worker, /application\/x-www-form-urlencoded/);
  assert.match(worker, /Authorization form is too large/);
  assert.doesNotMatch(worker, /request\.formData\(\)/);
});

test("expired pairing tickets are pruned without deleting device or command history", async () => {
  const worker = await read("worker.js");
  assert.match(worker, /DELETE FROM pairing_tickets WHERE expires_at<=\?/);
  assert.doesNotMatch(worker, /DELETE FROM devices|DELETE FROM commands/);
});

test("device pairing rate limiting reserves attempts atomically before validating the code", async () => {
  const worker = await read("worker.js");
  const schema = await read("schema.sql");
  const migration = await read("migrations/0005_pairing_attempts.sql");
  assert.doesNotMatch(worker, /SELECT attempts,window_expires_at FROM pairing_attempts WHERE ip_hash=/);
  assert.match(worker, /ON CONFLICT\(ip_hash\) DO UPDATE SET/);
  assert.match(worker, /pairing_attempts\.attempts\+1/);
  assert.match(worker, /updated_at=excluded\.updated_at RETURNING attempts/);
  assert.match(worker, /pairingAttempt\.attempts > 5/);
  assert.match(worker, /await digest\(pairingIp\)/);
  assert.match(schema, /CREATE TABLE pairing_attempts/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS pairing_attempts/);
});


test("MCP and OAuth reject media types with invalid suffixes while allowing parameters", async () => {
  const worker = await read("worker.js");
  assert.ok(worker.includes('mediaType !== "application/json"'));
  assert.ok(worker.includes('mediaType !== "application/x-www-form-urlencoded"'));
  assert.ok(!worker.includes('contentType.toLowerCase().includes("application/json")'));
  assert.ok(!worker.includes('contentType.toLowerCase().startsWith("application/x-www-form-urlencoded")'));
});

test("pairing endpoint requires a high-entropy secret of at least 32 characters", async () => {
  const worker = await read("worker.js");
  assert.ok(worker.includes('typeof env.PAIRING_CODE !== "string" || env.PAIRING_CODE.length < 32'));
});

test("poll marks expired queued and leased commands expired without deleting history", async () => {
  const worker = await read("worker.js");
  const expiryUpdate = worker.indexOf("UPDATE commands SET status='expired',lease_token_hash=NULL,lease_expires_at=NULL WHERE device_id=? AND expires_at<=?");
  const leaseClaim = worker.indexOf("UPDATE commands SET status='leased'");
  assert.ok(expiryUpdate >= 0);
  assert.ok(leaseClaim > expiryUpdate);
  assert.ok(worker.includes("status IN ('queued','leased')"));
  assert.doesNotMatch(worker, /DELETE FROM commands/);
});


test("OAuth consent nonces are stored hashed and consumed atomically exactly once", async () => {
  const worker = await read("worker.js");
  const schema = await read("schema.sql");
  const migration = await read("migrations/0006_oauth_consents.sql");
  assert.ok(worker.includes("INSERT INTO oauth_consents (nonce_hash,auth_query,created_at,expires_at)"));
  assert.ok(worker.includes("digest(nonce)"));
  assert.ok(worker.includes("UPDATE oauth_consents SET used_at=? WHERE nonce_hash=? AND used_at IS NULL AND expires_at>? RETURNING auth_query"));
  assert.ok(!worker.includes("OAUTH_KV.get(consentKey)"));
  assert.ok(!worker.includes("OAUTH_KV.delete(consentKey)"));
  assert.ok(schema.includes("CREATE TABLE oauth_consents"));
  assert.ok(migration.includes("nonce_hash TEXT PRIMARY KEY"));
  assert.ok(migration.includes("used_at TEXT"));
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM|ALTER TABLE devices|ALTER TABLE commands/i);
});


test("OAuth readiness requires the provider OAUTH_KV binding and independent owner secret", async () => {
  const worker = await read("worker.js");
  const config = await read("wrangler.toml");
  assert.ok(worker.includes("MCP_OWNER_CODE"));
  assert.ok(worker.includes("!env.OAUTH_KV"));
  assert.ok(config.includes('binding = "OAUTH_KV"'));
  assert.ok(config.includes('binding = "DB"'));
  assert.match(config, /^id\\s*=\\s*"[a-f0-9]{32}"$/m);
  assert.doesNotMatch(config, /REPLACE_WITH_REAL_OAUTH_KV_NAMESPACE_ID/);
});

test("MCP advertises and enforces bridge:read using the verified OAuth auth context", async () => {
  const worker = await read("worker.js");
  const security = await read("src/security.js");
  assert.match(worker, /requiredScopes:\s*\["bridge:read"\]/);
  assert.match(worker, /handleMcp\(request, this\.env, this\.ctx\.props, this\.ctx\.auth\)/);
  assert.match(worker, /hasRequiredScopes\(auth, \["bridge:read"\]\)/);
  assert.match(security, /export function hasRequiredScopes\(auth, requiredScopes\)/);
});
