// AES-256-GCM encryption for credentials stored in app_settings.
// Layout of the stored base64 blob:  iv(12) | ciphertext | tag(16)  (tag is
// appended by WebCrypto to the ciphertext automatically).

const enc = new TextEncoder();
const dec = new TextDecoder();

async function keyFrom(secret: string): Promise<CryptoKey> {
  // Derive a stable 256-bit key from SETTINGS_SECRET via SHA-256.
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", hash, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function encryptJSON(secret: string, value: unknown): Promise<string> {
  const key = await keyFrom(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = enc.encode(JSON.stringify(value));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  const combined = new Uint8Array(iv.length + ct.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ct), iv.length);
  return toB64(combined);
}

export async function decryptJSON<T = unknown>(secret: string, blob: string): Promise<T> {
  const key = await keyFrom(secret);
  const combined = fromB64(blob);
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(dec.decode(pt)) as T;
}

// --- Auth token (HMAC-signed, stateless) -------------------------------

export async function signToken(secret: string, expiresAtMs: number): Promise<string> {
  const payload = toB64(enc.encode(JSON.stringify({ exp: expiresAtMs })));
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return `${payload}.${toB64(sig)}`;
}

export async function verifyToken(secret: string, token: string): Promise<boolean> {
  try {
    const [payload, sig] = token.split(".");
    if (!payload || !sig) return false;
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify("HMAC", key, fromB64(sig), enc.encode(payload));
    if (!ok) return false;
    const { exp } = JSON.parse(dec.decode(fromB64(payload))) as { exp: number };
    return Date.now() < exp;
  } catch {
    return false;
  }
}
