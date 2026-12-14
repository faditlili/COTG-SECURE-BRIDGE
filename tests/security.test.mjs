import test from "node:test";
import assert from "node:assert/strict";
import { constantTimeEqual, escapeHtml, safeRelativePath } from "../src/security.js";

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
    "bad\u0000name",
    "a".repeat(513),
  ]) {
    assert.equal(safeRelativePath(value), false, JSON.stringify(value));
  }
});

test("escapeHtml encodes all HTML-sensitive characters", () => {
  assert.equal(escapeHtml("<script a=\"b\">&'"), "&lt;script a=&quot;b&quot;&gt;&amp;&#39;");
});

test("constantTimeEqual compares equal and unequal values safely", async () => {
  assert.equal(await constantTimeEqual("same-secret", "same-secret"), true);
  assert.equal(await constantTimeEqual("same-secret", "other-secret"), false);
  assert.equal(await constantTimeEqual("", ""), true);
  assert.equal(await constantTimeEqual("short", "longer"), false);
});
