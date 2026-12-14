const encoder = new TextEncoder();

const RESERVED_SEGMENTS = new Set([
  "build",
  "secrets",
  "secret",
  "credentials",
  ".git",
  ".gradle",
  ".idea",
]);

export function safeRelativePath(value, allowRoot = false) {
  if (typeof value !== "string" || value.length > 512) return false;
  if (value === "") return allowRoot;
  if (value.startsWith("/") || value.includes("\\") || value.includes("\0")) return false;

  const parts = value.split("/");
  return parts.every((part) => {
    if (!part || part === "." || part === ".." || part.startsWith(".")) return false;
    return !RESERVED_SEGMENTS.has(part.toLowerCase());
  });
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      case "'": return "&#39;";
      default: return character;
    }
  });
}

export async function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const a = new Uint8Array(leftHash);
  const b = new Uint8Array(rightHash);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a[index] ^ b[index];
  }
  return difference === 0;
}
