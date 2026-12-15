import test from "node:test";
import assert from "node:assert/strict";
import stagingWorker from "../worker.staging.js";

const origin = "https://cotg-secure-bridge-staging.cotg-secure-bridge.workers.dev";

async function call(path, { method = "GET", headers, body } = {}, env = {}) {
  const request = new Request(new URL(path, origin), { method, headers, body });
  return stagingWorker.fetch(request, env);
}

function responseBody(response) {
  return response.json();
}

function unusedDatabase() {
  return {
    prepare() {
      assert.fail("Database must not be accessed for this request");
    },
  };
}

test("staging health is explicitly device-only and disables caching", async () => {
  const response = await call("/health");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.deepEqual(await responseBody(response), {
    ok: true,
    service: "cotg-secure-bridge",
    protocol: 1,
    mcp: false,
    environment: "staging-device-api",
  });
});

test("staging answers CORS preflight without touching storage", async () => {
  const response = await call("/poll", {
    method: "OPTIONS",
    headers: {
      Origin: "https://example.com",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type,x-device-id",
    },
  }, { DB: unusedDatabase() });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.match(response.headers.get("access-control-allow-methods") || "", /POST/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /Authorization/i);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(await response.text(), "");
});

test("unknown routes return JSON 404 and polling rejects non-POST methods", async () => {
  const missing = await call("/missing");
  assert.equal(missing.status, 404);
  assert.deepEqual(await responseBody(missing), { error: "not_found" });

  const wrongMethod = await call("/poll", { method: "GET" });
  assert.equal(wrongMethod.status, 405);
  assert.deepEqual(await responseBody(wrongMethod), { error: "method_not_allowed" });
});

test("pair rejects an empty or malformed JSON body before database access", async () => {
  for (const body of ["", "{"]) {
    const response = await call("/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    }, { DB: unusedDatabase() });

    assert.equal(response.status, 400);
    assert.deepEqual(await responseBody(response), { error: "invalid_json" });
  }
});

test("pair distinguishes a valid JSON body with a malformed ticket", async () => {
  const response = await call("/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pairing_ticket: "invalid-ticket" }),
  }, { DB: unusedDatabase() });

  assert.equal(response.status, 400);
  assert.deepEqual(await responseBody(response), { error: "invalid_pairing_ticket" });
});

test("pair rejects request bodies above its 2 KiB limit", async () => {
  const response = await call("/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ padding: "x".repeat(2100) }),
  }, { DB: unusedDatabase() });

  assert.equal(response.status, 413);
  assert.deepEqual(await responseBody(response), { error: "request_too_large" });
});

test("a well-shaped but unknown ticket reaches the atomic D1 claim and is rejected", async () => {
  const statements = [];
  const DB = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(...values) {
          assert.equal(values.length, 4);
          return { first: async () => null };
        },
      };
    },
  };

  const response = await call("/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pairing_ticket: "a".repeat(64) }),
  }, { DB });

  assert.equal(response.status, 409);
  assert.deepEqual(await responseBody(response), {
    error: "pairing_ticket_invalid_expired_or_used",
  });
  assert.equal(statements.length, 1);
  assert.match(statements[0], /UPDATE pairing_tickets SET used_at=/);
  assert.match(statements[0], /used_at IS NULL AND expires_at>/);
});

test("pairing-ticket issuance remains disabled when the staging secret is absent", async () => {
  const response = await call("/pairing-ticket", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pairing_code: "not-a-real-secret", device_name: "test" }),
  }, { DB: unusedDatabase() });

  assert.equal(response.status, 503);
  assert.deepEqual(await responseBody(response), { error: "pairing_not_configured" });
});
