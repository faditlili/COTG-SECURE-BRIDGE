import { AuthorizationError, OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { WorkerEntrypoint } from "cloudflare:workers";
import { constantTimeEqual, escapeHtml, hasRequiredScopes, safeRelativePath } from "./src/security.js";

const ORIGIN = "https://cotg-secure-bridge.cotg-secure-bridge.workers.dev";
const RESOURCE = ORIGIN + "/mcp";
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

async function readFormBody(request, maxBytes) {
  const contentType = request.headers.get("Content-Type") || "";
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/x-www-form-urlencoded") {
    return { ok: false, unsupported: true, tooLarge: false };
  }
  const declaredLength = request.headers.get("Content-Length");
  if (/^\d+$/.test(declaredLength || "") && Number(declaredLength) > maxBytes) {
    return { ok: false, unsupported: false, tooLarge: true };
  }
  const reader = request.body?.getReader();
  if (!reader) return { ok: false, unsupported: false, tooLarge: false };
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, unsupported: false, tooLarge: true };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, value: new URLSearchParams(decoded) };
  } catch {
    return { ok: false, unsupported: false, tooLarge: false };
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
function htmlPage(title, body) {
  return new Response(
    "<!doctype html><html lang=\"ar\" dir=\"rtl\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"color-scheme\" content=\"light dark\"><title>" +
      escapeHtml(title) +
      "</title><style>body{font:16px system-ui;max-width:560px;margin:8vh auto;padding:24px;line-height:1.7}main{border:1px solid #8886;border-radius:16px;padding:24px}input,button{font:inherit;width:100%;box-sizing:border-box;padding:12px;margin:8px 0}button{cursor:pointer}small{opacity:.75}</style></head><body><main><h1>" +
      escapeHtml(title) +
      "</h1>" +
      body +
      "</main></body></html>",
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } }
  );
}
function oauthError(error) {
  if (!(error instanceof AuthorizationError)) return text("Authorization request failed.", 400);
  if (!error.redirectUri) return text(error.description || "Invalid authorization request.", 400);
  const target = new URL(error.redirectUri);
  target.searchParams.set("error", error.code);
  target.searchParams.set("error_description", error.description);
  if (error.state) target.searchParams.set("state", error.state);
  if (error.issuer) target.searchParams.set("iss", error.issuer);
  return Response.redirect(target.toString(), 302);
}
function mcpResult(id, result) {
  return json({ jsonrpc: "2.0", id, result });
}
function mcpError(id, code, message) {
  return json({ jsonrpc: "2.0", id, error: { code, message } });
}

const mcpTools = [
  {
    name: "bridge_list_devices",
    description: "Use this to list paired CodeOnTheGo devices and their connection metadata. Does not expose device tokens.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "oauth2", scopes: ["bridge:read"] }],
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "bridge_queue_list_dir",
    description: "Queue a read-only directory listing on the explicitly selected paired device. First call bridge_list_devices and pass its device_id. SAF devices list the user-selected document tree; CodeOnTheGo IDE plugin devices list only entries inferred from files already open in the editor. Supply a relative path; use an empty path for the selected root. Returns a command_id; then call bridge_get_command_result with the same device_id.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "oauth2", scopes: ["bridge:read"] }],
    inputSchema: {
      type: "object",
      properties: {
        device_id: { type: "string", pattern: "^cotg_[a-f0-9]{16}$" },
        path: { type: "string", description: "Relative path under the selected project root. Empty string means the selected root." }
      },
      required: ["device_id", "path"],
      additionalProperties: false,
    },
  },
  {
    name: "bridge_queue_read_file",
    description: "Queue a read-only UTF-8 file read on the explicitly selected paired device. First call bridge_list_devices and pass its device_id. SAF devices read under the user-selected document tree; CodeOnTheGo IDE plugin devices can read only files already open in the IDE editor. Hidden, credential, and build paths are blocked. Maximum 16 KiB.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "oauth2", scopes: ["bridge:read"] }],
    inputSchema: {
      type: "object",
      properties: {
        device_id: { type: "string", pattern: "^cotg_[a-f0-9]{16}$" },
        path: { type: "string", description: "Relative file path under the selected project root." },
        max_bytes: { type: "integer", minimum: 1, maximum: 16384, default: 16384 },
      },
      required: ["device_id", "path"],
      additionalProperties: false,
    },
  },
  {
    name: "bridge_get_command_result",
    description: "Retrieve a read-only command result, scoped to the same explicit device_id used when queuing the command.",
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    securitySchemes: [{ type: "oauth2", scopes: ["bridge:read"] }],
    inputSchema: {
      type: "object",
      properties: {
        device_id: { type: "string", pattern: "^cotg_[a-f0-9]{16}$" },
        command_id: { type: "integer", minimum: 1 }
      },
      required: ["device_id", "command_id"],
      additionalProperties: false,
    },
  },
];

async function handleMcp(request, env, authProps, auth) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (authProps?.ownerId !== "cotg-owner") return json({ error: "unauthorized" }, 401);
  if (!hasRequiredScopes(auth, ["bridge:read"])) {
    return json({ error: "insufficient_scope", required_scopes: ["bridge:read"] }, 403);
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const contentType = request.headers.get("Content-Type") || "";
  const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") return json({ error: "unsupported_media_type" }, 415);
  const parsedBody = await readJsonBody(request, 64 * 1024);
  if (!parsedBody.ok) return mcpError(null, -32700, parsedBody.tooLarge ? "Request too large" : "Parse error");
  const body = parsedBody.value;
  if (!body || typeof body !== "object" || Array.isArray(body) ||
    body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return mcpError(body?.id ?? null, -32600, "Invalid Request");
  }
  const id = body.id ?? null;
  if (body.method === "initialize") {
    return mcpResult(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "cotg-secure-bridge", version: "1.1.0" },
    });
  }
  if (body.method === "notifications/initialized") return new Response(null, { status: 202, headers: cors });
  if (body.method === "ping") return mcpResult(id, {});
  if (body.method === "tools/list") return mcpResult(id, { tools: mcpTools });
  if (body.method !== "tools/call") return mcpError(id, -32601, "Method not found");

  const name = body.params?.name;
  const args = body.params?.arguments || {};
  if (!mcpTools.some((tool) => tool.name === name)) return mcpError(id, -32602, "Unknown tool");

  try {
    if (name === "bridge_list_devices") {
      const rows = await env.DB.prepare(
        "SELECT id,name,created_at,last_seen FROM devices WHERE active=1 ORDER BY last_seen DESC LIMIT 20"
      ).all();
      return mcpResult(id, { content: [{ type: "text", text: JSON.stringify(rows.results || []) }] });
    }

    if (name === "bridge_queue_list_dir" || name === "bridge_queue_read_file") {
      const path = args.path;
      const kind = name === "bridge_queue_list_dir" ? "list_dir" : "read_file";
      if (!safeRelativePath(path, kind === "list_dir")) return mcpError(id, -32602, "Unsafe relative path");
      let maxBytes = 16384;
      if (kind === "read_file") {
        if (args.max_bytes !== undefined && (!Number.isInteger(args.max_bytes) || args.max_bytes < 1 || args.max_bytes > 16384)) {
          return mcpError(id, -32602, "Invalid max_bytes");
        }
        maxBytes = args.max_bytes ?? 16384;
      }
      if (typeof args.device_id !== "string" || !/^cotg_[a-f0-9]{16}$/.test(args.device_id)) {
        return mcpError(id, -32602, "Invalid device_id");
      }
      const device = await env.DB.prepare(
        "SELECT id FROM devices WHERE id=? AND active=1"
      ).bind(args.device_id).first();
      if (!device) return mcpError(id, -32001, "Paired active device not found");

      const payload = kind === "list_dir" ? { path } : { path, max_bytes: maxBytes };
      const now = new Date();
      const expires = new Date(now.getTime() + 5 * 60 * 1000).toISOString();
      const inserted = await env.DB.prepare(
        "INSERT INTO commands (device_id,kind,payload_json,status,created_at,expires_at) VALUES (?,?,?,'queued',?,?) RETURNING id"
      ).bind(device.id, kind, JSON.stringify(payload), now.toISOString(), expires).first();
      return mcpResult(id, {
        content: [{ type: "text", text: JSON.stringify({ command_id: inserted.id, status: "queued", expires_at: expires }) }],
      });
    }

    if (name === "bridge_get_command_result") {
      if (!Number.isSafeInteger(args.command_id) || args.command_id < 1) return mcpError(id, -32602, "Invalid command_id");
      const now = new Date().toISOString();
      if (typeof args.device_id !== "string" || !/^cotg_[a-f0-9]{16}$/.test(args.device_id)) {
        return mcpError(id, -32602, "Invalid device_id");
      }
      const device = await env.DB.prepare(
        "SELECT id FROM devices WHERE id=? AND active=1"
      ).bind(args.device_id).first();
      if (!device) return mcpError(id, -32001, "Paired active device not found");
      await env.DB.prepare(
        "UPDATE commands SET status='expired',lease_token_hash=NULL,lease_expires_at=NULL WHERE id=? AND device_id=? AND expires_at<=? AND status IN ('queued','leased')"
      ).bind(args.command_id, args.device_id, now).run();
      const row = await env.DB.prepare(
        "SELECT c.id,c.status,c.result_json,c.error_text,c.created_at,c.completed_at FROM commands c WHERE c.id=? AND c.device_id=?"
      ).bind(args.command_id, args.device_id).first();
      if (!row) return mcpError(id, -32004, "Command not found");
      const result = {
        id: row.id,
        status: row.status,
        result: row.result_json ? JSON.parse(row.result_json) : null,
        error: row.error_text,
        created_at: row.created_at,
        completed_at: row.completed_at,
      };
      return mcpResult(id, { content: [{ type: "text", text: JSON.stringify(result) }] });
    }
  } catch {
    return mcpError(id, -32603, "Bridge internal error");
  }
  return mcpError(id, -32602, "Invalid tool arguments");
}

async function authorize(request, env) {
  if (typeof env.MCP_OWNER_CODE !== "string" || env.MCP_OWNER_CODE.length < 32 || !env.OAUTH_KV) {
    return text("OAuth setup is incomplete. Configure OAUTH_KV and MCP_OWNER_CODE (at least 32 characters).", 503);
  }
  const url = new URL(request.url);

  if (request.method === "GET") {
    let oauthRequest;
    try {
      oauthRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request);
    } catch (error) {
      return oauthError(error);
    }
    const client = await env.OAUTH_PROVIDER.lookupClient(oauthRequest.clientId);
    if (!client) return text("Unknown OAuth client.", 400);
    if (url.search.length > 8192) return text("Authorization request is too large.", 414);
    const nonce = randomHex(24);
    const consentCreatedAt = new Date().toISOString();
    const consentExpiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    await env.DB.prepare(
      "DELETE FROM oauth_consents WHERE expires_at<=? OR used_at IS NOT NULL"
    ).bind(consentCreatedAt).run();
    await env.DB.prepare(
      "INSERT INTO oauth_consents (nonce_hash,auth_query,created_at,expires_at) VALUES (?,?,?,?)"
    ).bind(await digest(nonce), url.search, consentCreatedAt, consentExpiresAt).run();
    const requestedScopes = oauthRequest.scope.filter((scope) => scope === "bridge:read");
    const body =
      "<p><strong>" + escapeHtml(client.clientName || "MCP client") + "</strong> يطلب ربطاً بجسر CodeOnTheGo.</p>" +
      "<p>الصلاحية المطلوبة: قراءة فقط لمحتويات مجلد المشروع الذي تختاره يدوياً داخل تطبيق Android. لا توجد صلاحية كتابة أو حذف أو تنفيذ أوامر.</p>" +
      "<p>النطاقات: " + escapeHtml(requestedScopes.join(", ") || "لا توجد صلاحيات قراءة مطلوبة") + "</p>" +
      "<form method=\"post\" action=\"/authorize\">" +
      "<input type=\"hidden\" name=\"nonce\" value=\"" + nonce + "\">" +
      "<label for=\"owner_code\">رمز مالك الجسر</label>" +
      "<input id=\"owner_code\" name=\"owner_code\" type=\"password\" autocomplete=\"current-password\" minlength=\"32\" required>" +
      "<button type=\"submit\" name=\"decision\" value=\"allow\">موافقة وربط ChatGPT</button>" +
      "<button type=\"submit\" name=\"decision\" value=\"deny\">رفض</button>" +
      "</form><small>لا تضع هذا الرمز في المحادثة أو في ملفات Git. أدخله فقط في صفحة Worker الرسمية عبر HTTPS.</small>";
    return htmlPage("تأكيد ربط ChatGPT", body);
  }

  if (request.method !== "POST") return text("Method not allowed.", 405);
  const origin = request.headers.get("Origin");
  if (origin !== ORIGIN) return text("Cross-origin authorization is not allowed.", 403);
  const parsedForm = await readFormBody(request, 8192);
  if (!parsedForm.ok) {
    return text(
      parsedForm.tooLarge ? "Authorization form is too large." :
        parsedForm.unsupported ? "Unsupported authorization form encoding." : "Invalid authorization form.",
      parsedForm.tooLarge ? 413 : parsedForm.unsupported ? 415 : 400
    );
  }
  const form = parsedForm.value;
  const nonce = form.get("nonce");
  if (typeof nonce !== "string" || !/^[a-f0-9]{48}$/.test(nonce)) return text("Invalid or expired consent request.", 400);
  const consentNow = new Date().toISOString();
  const consent = await env.DB.prepare(
    "UPDATE oauth_consents SET used_at=? WHERE nonce_hash=? AND used_at IS NULL AND expires_at>? RETURNING auth_query"
  ).bind(consentNow, await digest(nonce), consentNow).first();
  if (!consent || typeof consent.auth_query !== "string" ||
    !consent.auth_query.startsWith("?") || consent.auth_query.length > 8192) {
    return text("Consent request expired or already used. Restart the connection from ChatGPT.", 400);
  }
  const authUrl = new URL("/authorize" + consent.auth_query, url.origin);
  let oauthRequest;
  try {
    oauthRequest = await env.OAUTH_PROVIDER.parseAuthRequest(new Request(authUrl.toString()));
  } catch (error) {
    return oauthError(error);
  }
  const client = await env.OAUTH_PROVIDER.lookupClient(oauthRequest.clientId);
  if (!client) return text("Unknown OAuth client.", 400);

  if (form.get("decision") !== "allow") {
    const target = new URL(oauthRequest.redirectUri);
    target.searchParams.set("error", "access_denied");
    target.searchParams.set("error_description", "The resource owner denied access.");
    target.searchParams.set("state", oauthRequest.state);
    if (oauthRequest.issuer) target.searchParams.set("iss", oauthRequest.issuer);
    return Response.redirect(target.toString(), 302);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const attemptsKey = await digest(ip);
  const attemptsNow = new Date().toISOString();
  await env.DB.prepare("DELETE FROM oauth_attempts WHERE window_expires_at<=?").bind(attemptsNow).run();
  const windowExpiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const oauthAttempt = await env.DB.prepare(
    "INSERT INTO oauth_attempts (ip_hash,attempts,window_expires_at,updated_at) VALUES (?,1,?,?) " +
    "ON CONFLICT(ip_hash) DO UPDATE SET " +
    "attempts=CASE WHEN oauth_attempts.window_expires_at<=? THEN 1 ELSE oauth_attempts.attempts+1 END, " +
    "window_expires_at=CASE WHEN oauth_attempts.window_expires_at<=? THEN excluded.window_expires_at ELSE oauth_attempts.window_expires_at END, " +
    "updated_at=excluded.updated_at RETURNING attempts"
  ).bind(attemptsKey, windowExpiresAt, attemptsNow, attemptsNow, attemptsNow).first();
  if (!oauthAttempt || oauthAttempt.attempts > 5) {
    return text("Too many attempts. Wait 15 minutes and restart authorization.", 429);
  }

  const submittedCode = form.get("owner_code");
  const validCode = typeof submittedCode === "string" &&
    await constantTimeEqual(submittedCode, env.MCP_OWNER_CODE);
  if (!validCode) {
    return text("Owner code is incorrect. Restart authorization from ChatGPT.", 401);
  }
  await env.DB.prepare("DELETE FROM oauth_attempts WHERE ip_hash=?").bind(attemptsKey).run();

  const grantedScopes = oauthRequest.scope.filter((scope) => scope === "bridge:read");
  if (!grantedScopes.includes("bridge:read")) {
    const target = new URL(oauthRequest.redirectUri);
    target.searchParams.set("error", "invalid_scope");
    target.searchParams.set("error_description", "The required read-only scope was not requested.");
    target.searchParams.set("state", oauthRequest.state);
    if (oauthRequest.issuer) target.searchParams.set("iss", oauthRequest.issuer);
    return Response.redirect(target.toString(), 302);
  }

  const { redirectTo } = await env.OAUTH_PROVIDER.completeAuthorization({
    request: oauthRequest,
    userId: "cotg-owner",
    metadata: { clientName: client.clientName || "MCP client" },
    scope: grantedScopes,
    props: { ownerId: "cotg-owner" },
  });
  return Response.redirect(redirectTo, 302);
}

async function handleDeviceApi(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const url = new URL(request.url);
  if (url.pathname === "/health" && request.method === "GET") {
    return json({ ok: true, service: "cotg-secure-bridge", protocol: 1, mcp: true });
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

class McpApiHandler extends WorkerEntrypoint {
  async fetch(request) {
    return handleMcp(request, this.env, this.ctx.props, this.ctx.auth);
  }
}

const defaultHandler = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/authorize") return authorize(request, env);
    return handleDeviceApi(request, env);
  },
};

export default new OAuthProvider({
  apiRoute: "/mcp",
  apiHandler: McpApiHandler,
  defaultHandler,
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  scopesSupported: ["bridge:read"],
  requiredScopes: ["bridge:read"],
  clientIdMetadataDocumentEnabled: true,
  resourceMetadata: {
    resource: RESOURCE,
    authorization_servers: [ORIGIN],
    scopes_supported: ["bridge:read"],
    bearer_methods_supported: ["header"],
    resource_name: "COTG Secure Bridge",
  },
});
