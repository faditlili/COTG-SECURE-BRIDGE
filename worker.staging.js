// Staging-only device API harness. OAuth/MCP is intentionally not included.
import { constantTimeEqual, safeRelativePath } from "./src/security.js";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Device-Id",
  "Cache-Control": "no-store",
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
const text = (value, status = 200) =>
  new Response(value, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });

async function readJsonBody(request, maxBytes) {
  const declaredLength = request.headers.get("Content-Length");
  if (/^\d+$/.test(declaredLength || "") && Number(declaredLength) > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, tooLarge: false };

  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return { ok: true, value };
  } catch {
    return { ok: false, tooLarge: false };
  } finally {
    reader.releaseLock();
  }
}
async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
function randomHex(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return [...data].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function handleDeviceApi(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    return json({ ok: true, service: "cotg-secure-bridge", protocol: 1, mcp: false, environment: "staging-device-api" });
  }

  if (url.pathname === "/pairing-ticket" && request.method === "POST") {
    if (typeof env.PAIRING_CODE !== "string" || env.PAIRING_CODE.length < 32) {
      return json({ error: "pairing_not_configured" }, 503);
    }
    const parsedBody = await readJsonBody(request, 2048);
    if (!parsedBody.ok) return json({ error: parsedBody.tooLarge ? "request_too_large" : "invalid_json" }, parsedBody.tooLarge ? 413 : 400);
    const body = parsedBody.value;
    const deviceName = typeof body?.device_name === "string" ? body.device_name.trim() : "";
    if (
      typeof body?.pairing_code !== "string" ||
      deviceName.length < 1 ||
      deviceName.length > 60 ||
      /[\u0000-\u001f\u007f]/.test(deviceName)
    ) {
      return json({ error: "invalid_pairing_request" }, 400);
    }
    const pairingIp = request.headers.get("CF-Connecting-IP") || "unknown";
    const pairingIpHash = await digest(pairingIp);
    const pairingNow = new Date().toISOString();
    await env.DB.prepare("DELETE FROM pairing_attempts WHERE window_expires_at<=?").bind(pairingNow).run();
    const pairingWindowExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const pairingAttempt = await env.DB.prepare(
      "INSERT INTO pairing_attempts (ip_hash,attempts,window_expires_at,updated_at) VALUES (?,1,?,?) " +
      "ON CONFLICT(ip_hash) DO UPDATE SET " +
      "attempts=CASE WHEN pairing_attempts.window_expires_at<=? THEN 1 ELSE pairing_attempts.attempts+1 END, " +
      "window_expires_at=CASE WHEN pairing_attempts.window_expires_at<=? THEN excluded.window_expires_at ELSE pairing_attempts.window_expires_at END, " +
      "updated_at=excluded.updated_at RETURNING attempts"
    ).bind(pairingIpHash, pairingWindowExpiresAt, pairingNow, pairingNow, pairingNow).first();
    if (!pairingAttempt || pairingAttempt.attempts > 5) {
      return json({ error: "pairing_rate_limited" }, 429);
    }
    if (!await constantTimeEqual(body.pairing_code, env.PAIRING_CODE)) {
      return json({ error: "invalid_pairing_code" }, 401);
    }
    await env.DB.prepare("DELETE FROM pairing_attempts WHERE ip_hash=?").bind(pairingIpHash).run();

    // The owner secret only mints a short-lived, single-use ticket. It is never
    // stored in D1 and is not needed for subsequent device authentication.
    const ticket = randomHex(32);
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
    await env.DB.prepare("DELETE FROM pairing_tickets WHERE expires_at<=?").bind(createdAt).run();
    await env.DB.prepare(
      "INSERT INTO pairing_tickets (token_hash,device_name,created_at,expires_at) VALUES (?,?,?,?)"
    ).bind(await digest(ticket), deviceName, createdAt, expiresAt).run();
    return json({ ok: true, pairing_ticket: ticket, expires_at: expiresAt });
  }

  if (url.pathname === "/pair" && request.method === "POST") {
    const parsedBody = await readJsonBody(request, 2048);
    if (!parsedBody.ok) return json({ error: parsedBody.tooLarge ? "request_too_large" : "invalid_json" }, parsedBody.tooLarge ? 413 : 400);
    const body = parsedBody.value;
    if (typeof body?.pairing_ticket !== "string" || !/^[a-f0-9]{64}$/.test(body.pairing_ticket)) {
      return json({ error: "invalid_pairing_ticket" }, 400);
    }

    const deviceId = "cotg_" + randomHex(8);
    const token = randomHex(32);
    const now = new Date().toISOString();
    // UPDATE ... RETURNING is an atomic compare-and-consume: concurrent attempts
    // with the same ticket cannot both create a device.
    const claim = await env.DB.prepare(
      "UPDATE pairing_tickets SET used_at=?,device_id=? WHERE token_hash=? AND used_at IS NULL AND expires_at>? RETURNING device_name"
    ).bind(now, deviceId, await digest(body.pairing_ticket), now).first();
    if (!claim) return json({ error: "pairing_ticket_invalid_expired_or_used" }, 409);

    await env.DB.prepare(
      "INSERT INTO devices (id,token_hash,name,active,created_at) VALUES (?,?,?,1,?)"
    ).bind(deviceId, await digest(token), claim.device_name, now).run();
    return json({ ok: true, device_id: deviceId, device_token: token });
  }

  if (url.pathname !== "/poll" && url.pathname !== "/result" && url.pathname !== "/heartbeat") return json({ error: "not_found" }, 404);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const deviceId = request.headers.get("X-Device-Id") || "";
  const bearer = request.headers.get("Authorization") || "";
  if (!/^cotg_[a-f0-9]{16}$/.test(deviceId) || !/^Bearer [a-f0-9]{64}$/.test(bearer)) {
    return json({ error: "unauthorized" }, 401);
  }
  const tokenHash = await digest(bearer.slice(7));
  const device = await env.DB.prepare(
    "SELECT id FROM devices WHERE id=? AND token_hash=? AND active=1"
  ).bind(deviceId, tokenHash).first();
  if (!device) return json({ error: "unauthorized" }, 401);

  if (url.pathname === "/poll") {
    const parsedBody = await readJsonBody(request, 1024);
    if (!parsedBody.ok || !parsedBody.value || typeof parsedBody.value !== "object" || Array.isArray(parsedBody.value)) {
      return json({ error: parsedBody.tooLarge ? "request_too_large" : "invalid_poll_request" }, parsedBody.tooLarge ? 413 : 400);
    }
    const now = new Date().toISOString();
    // Retire expired queue entries without deleting their audit history.
    await env.DB.prepare(
      "UPDATE commands SET status='expired',lease_token_hash=NULL,lease_expires_at=NULL WHERE device_id=? AND expires_at<=? AND status IN ('queued','leased')"
    ).bind(deviceId, now).run();
    const leaseToken = randomHex(32);
    const leaseTokenHash = await digest(leaseToken);
    const leaseExpiresAt = new Date(Date.now() + 90 * 1000).toISOString();
    const row = await env.DB.prepare(
      "UPDATE commands SET status='leased',claimed_at=?,lease_token_hash=?,lease_expires_at=? WHERE id=(SELECT id FROM commands WHERE device_id=? AND expires_at>? AND (status='queued' OR (status='leased' AND lease_expires_at<=?)) ORDER BY id LIMIT 1) AND (status='queued' OR (status='leased' AND lease_expires_at<=?)) RETURNING id,kind,payload_json,expires_at,lease_expires_at"
    ).bind(now, leaseTokenHash, leaseExpiresAt, deviceId, now, now, now).first();
    await env.DB.prepare("UPDATE devices SET last_seen=? WHERE id=?").bind(now, deviceId).run();
    if (!row) return json({ command: null });
    let payload;
    try {
      payload = JSON.parse(row.payload_json);
    } catch {
      await env.DB.prepare("UPDATE commands SET status='failed',error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND status='leased' AND lease_token_hash=?")
        .bind("invalid command payload", row.id, leaseTokenHash).run();
      return json({ error: "invalid_command_payload" }, 500);
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      await env.DB.prepare("UPDATE commands SET status='failed',error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND status='leased' AND lease_token_hash=?")
        .bind("invalid command payload shape", row.id, leaseTokenHash).run();
      return json({ error: "invalid_command_payload" }, 500);
    }
    if (!["list_dir", "read_file"].includes(row.kind)) {
      await env.DB.prepare("UPDATE commands SET status='failed',error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND status='leased' AND lease_token_hash=?")
        .bind("unsupported command kind", row.id, leaseTokenHash).run();
      return json({ error: "unsupported_command" }, 400);
    }
    if (!safeRelativePath(payload.path, row.kind === "list_dir")) {
      await env.DB.prepare("UPDATE commands SET status='failed',error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND status='leased' AND lease_token_hash=?")
        .bind("unsafe path", row.id, leaseTokenHash).run();
      return json({ error: "unsafe_path" }, 400);
    }
    if (row.kind === "read_file" &&
      (!Number.isInteger(payload.max_bytes) || payload.max_bytes < 1 || payload.max_bytes > 16384)) {
      await env.DB.prepare("UPDATE commands SET status='failed',error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND status='leased' AND lease_token_hash=?")
        .bind("invalid read limit", row.id, leaseTokenHash).run();
      return json({ error: "invalid_read_limit" }, 400);
    }
    return json({ command: { id: row.id, kind: row.kind, payload, expires_at: row.expires_at, lease_token: leaseToken, lease_expires_at: row.lease_expires_at } });
  }

  if (url.pathname === "/heartbeat") {
    const parsedBody = await readJsonBody(request, 1024);
    if (!parsedBody.ok) return json({ error: parsedBody.tooLarge ? "request_too_large" : "invalid_json" }, parsedBody.tooLarge ? 413 : 400);
    const body = parsedBody.value;
    if (!body || typeof body !== "object" || Array.isArray(body) ||
      !Number.isSafeInteger(body.command_id) || typeof body.lease_token !== "string" ||
      !/^[a-f0-9]{64}$/.test(body.lease_token)) {
      return json({ error: "invalid_heartbeat" }, 400);
    }
    const now = new Date().toISOString();
    const requestedExpiry = new Date(Date.now() + 90 * 1000).toISOString();
    const update = await env.DB.prepare(
      "UPDATE commands SET lease_expires_at=MIN(expires_at,?) WHERE id=? AND device_id=? AND status='leased' AND lease_token_hash=? AND lease_expires_at>? AND expires_at>? RETURNING lease_expires_at"
    ).bind(requestedExpiry, body.command_id, deviceId, await digest(body.lease_token), now, now).first();
    if (!update) return json({ error: "lease_not_active" }, 409);
    await env.DB.prepare("UPDATE devices SET last_seen=? WHERE id=?").bind(now, deviceId).run();
    return json({ ok: true, lease_expires_at: update.lease_expires_at });
  }

  const parsedBody = await readJsonBody(request, 128 * 1024);
  if (!parsedBody.ok) return json({ error: parsedBody.tooLarge ? "request_too_large" : "invalid_json" }, parsedBody.tooLarge ? 413 : 400);
  const body = parsedBody.value;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
    !Number.isSafeInteger(body.command_id) || !["done", "failed"].includes(body.status) ||
    typeof body.lease_token !== "string" || !/^[a-f0-9]{64}$/.test(body.lease_token)) {
    return json({ error: "invalid_result" }, 400);
  }
  if (body.result !== undefined && body.result !== null &&
    (typeof body.result !== "object" || Array.isArray(body.result))) {
    return json({ error: "invalid_result_payload" }, 400);
  }
  const resultText = JSON.stringify(body.result ?? null);
  const errorText = typeof body.error === "string" ? body.error.slice(0, 1000) : null;
  if (new TextEncoder().encode(resultText).byteLength > 100000) return json({ error: "result_too_large" }, 413);
  const now = new Date().toISOString();
  const update = await env.DB.prepare(
    "UPDATE commands SET status=?,completed_at=?,result_json=?,error_text=?,lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND device_id=? AND status='leased' AND lease_token_hash=? AND lease_expires_at>? AND expires_at>?"
  ).bind(body.status, now, resultText, errorText, body.command_id, deviceId, await digest(body.lease_token), now, now).run();
  if (!update.meta || update.meta.changes !== 1) return json({ error: "command_not_leased_or_expired" }, 409);
  await env.DB.prepare("UPDATE devices SET last_seen=? WHERE id=?").bind(now, deviceId).run();
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    return handleDeviceApi(request, env);
  },
};
