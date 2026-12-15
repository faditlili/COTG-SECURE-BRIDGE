const encoder = new TextEncoder();

const RESERVED_SEGMENTS = new Set([
  "build", "out", "target", "node_modules",
  "secrets", "secret", "credentials", "credential",
  ".git", ".gradle", ".idea", ".ssh", ".aws", ".azure",
  ".gnupg", ".wrangler", ".terraform",
]);

const SENSITIVE_NAMES = new Set([
  ".npmrc", ".pypirc", ".netrc", ".dockerconfigjson",
  "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
  "authorized_keys", "known_hosts",
  "google-services.json", "firebase-adminsdk.json",
]);

const SENSITIVE_EXTENSIONS = /\.(?:pem|key|p8|p12|pfx|jks|keystore|ppk|der|mobileprovision|tfstate|tfstate\.backup)$/i;
const SENSITIVE_NAME_PATTERN = /(?:^|[._-])(?:secret|secrets|credential|credentials|private[-_]?key|api[-_]?key|access[-_]?token|refresh[-_]?token|service[-_]?account)(?:[._-]|$)/i;

export function isSensitiveFileName(value) {
  if (typeof value !== "string" || value.length === 0) return true;
  const name = value.toLowerCase();
  return SENSITIVE_NAMES.has(name) ||
    SENSITIVE_EXTENSIONS.test(name) ||
    SENSITIVE_NAME_PATTERN.test(name);
}

export function safeRelativePath(value, allowRoot = false) {
  if (typeof value !== "string" || value.length > 512) return false;
  if (value === "") return allowRoot;
  // Keep the Worker and Android path policies aligned. Colons can introduce
  // drive/URI-like paths, while control characters can confuse logs/providers.
  if (
    value.startsWith("/") ||
    value.includes("\\") ||
    value.includes("\0") ||
    value.includes(":") ||
    /[\u0001-\u001f\u007f]/.test(value)
  ) return false;

  const parts = value.split("/");
  return parts.every((part) => {
    if (!part || part.trim().length === 0 || part === "." || part === ".." || part.startsWith(".")) return false;
    if (RESERVED_SEGMENTS.has(part.toLowerCase())) return false;
    if (isSensitiveFileName(part)) return false;
    return true;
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

/**
 * OAuthProvider advertises requiredScopes but leaves enforcement to the resource handler.
 * Accept only the verified scope array supplied by the provider's auth context.
 */
export function hasRequiredScopes(auth, requiredScopes) {
  if (!auth || !Array.isArray(auth.scope) || !Array.isArray(requiredScopes)) return false;
  return requiredScopes.every((scope) =>
    typeof scope === "string" && scope.length > 0 && auth.scope.includes(scope)
  );
}
