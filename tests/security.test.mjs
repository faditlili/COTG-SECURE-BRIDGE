import test from "node:test";
import assert from "node:assert/strict";
import { constantTimeEqual, escapeHtml, hasRequiredScopes, isSensitiveFileName, safeRelativePath } from "../src/security.js";

test("hasRequiredScopes accepts the exact granted bridge read scope", () => {
  assert.equal(hasRequiredScopes({ scope: ["bridge:read"] }, ["bridge:read"]), true);
});

test("hasRequiredScopes rejects missing, partial, malformed, and non-array scopes", () => {
  assert.equal(hasRequiredScopes({ scope: [] }, ["bridge:read"]), false);
  assert.equal(hasRequiredScopes({ scope: ["bridge:write"] }, ["bridge:read"]), false);
  assert.equal(hasRequiredScopes({ scope: ["bridge:readwrite"] }, ["bridge:read"]), false);
  assert.equal(hasRequiredScopes({ scope: "bridge:read" }, ["bridge:read"]), false);
  assert.equal(hasRequiredScopes(null, ["bridge:read"]), false);
  assert.equal(hasRequiredScopes({ scope: ["bridge:read"] }, []), true);
});

test("safeRelativePath accepts ordinary project-relative paths", () => {
  assert.equal(safeRelativePath("app/src/MainActivity.kt"), true);
  assert.equal(safeRelativePath("README.md"), true);
});

test("safeRelativePath permits an empty path only for listing the selected root", () => {
  assert.equal(safeRelativePath("", true), true);
  assert.equal(safeRelativePath(""), false);
});

test("safeRelativePath rejects traversal, absolute, hidden, reserved, and malformed paths", () => {
  for (const value of [
    "/etc/passwd",
    "../secrets.txt",
    "src/../../private",
    ".env",
    "src/.hidden",
    "build/output.apk",
    ".git/config",
    ".gradle/caches",
    "credentials/token.json",
    "folder\\file.txt",
    " /README.md",
    "folder/ /file.txt",
    "bad\\0name",
    "a".repeat(513),
  ]) {
    assert.equal(safeRelativePath(value), false, JSON.stringify(value));
  }
});

test("safeRelativePath rejects drive-like, URI-like, and control-character paths", () => {
  for (const value of [
    "C:/private/file.txt",
    "folder:name.txt",
    "content://provider/document/1",
    "folder/line\\nbreak.txt",
    "folder/tab\\tname.txt",
    "folder/delete\\u007fname.txt",
  ]) {
    assert.equal(safeRelativePath(value), false, JSON.stringify(value));
  }
});

test("sensitive credential files and key material are rejected", () => {
  for (const value of [
    "release.keystore",
    "signing/upload-key.jks",
    "certs/client.p12",
    "keys/private.pem",
    "keys/id_rsa",
    "keys/id_ed25519",
    "config/service-account.json",
    "config/google-services.json",
    "config/api-key.properties",
    "config/refresh_token.txt",
    "config/client-secret.json",
    "keys/private.pem/archive.txt",
    ".npmrc",
    ".pypirc",
  ]) {
    assert.equal(safeRelativePath(value), false, value);
  }
});

test("reserved directories are rejected case-insensitively", () => {
  for (const value of [
    "Build/outputs/app.apk",
    "NODE_MODULES/package/index.js",
    ".ssh/known_hosts",
    ".aws/config",
    ".wrangler/state.json",
    ".terraform/terraform.tfstate",
    "target/classes/Main.class",
  ]) {
    assert.equal(safeRelativePath(value), false, value);
  }
});

test("isSensitiveFileName is conservative and case-insensitive", () => {
  assert.equal(isSensitiveFileName("Release.KEYSTORE"), true);
  assert.equal(isSensitiveFileName("service_account.JSON"), true);
  assert.equal(isSensitiveFileName("MainActivity.kt"), false);
  assert.equal(isSensitiveFileName("README.md"), false);
});

test("escapeHtml encodes all HTML-sensitive characters", () => {
  assert.equal(escapeHtml(`<script a="b">&'`), "&lt;script a=&quot;b&quot;&gt;&amp;&#39;");
});

test("constantTimeEqual compares equal and unequal values safely", async () => {
  assert.equal(await constantTimeEqual("same-secret", "same-secret"), true);
  assert.equal(await constantTimeEqual("same-secret", "other-secret"), false);
  assert.equal(await constantTimeEqual("", ""), true);
  assert.equal(await constantTimeEqual("short", "longer"), false);
});
