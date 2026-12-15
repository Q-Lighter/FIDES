/**
 * Small wrappers around the browser's built-in Web Crypto.
 *
 * Used for PIN and recovery code hashes (PBKDF2) and for password-protected
 * backups (PBKDF2 key + AES-GCM). Works in the browser and in Node tests.
 */

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function subtle() {
  const value = globalThis.crypto && globalThis.crypto.subtle;
  if (!value) throw new Error("Web Crypto is not available in this browser.");
  return value;
}

export function randomBytes(length) {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== "function") {
    throw new Error("Web Crypto is not available in this browser.");
  }
  const bytes = new Uint8Array(length);
  c.getRandomValues(bytes);
  return bytes;
}

export function utf8(text) {
  return new TextEncoder().encode(text);
}

export function fromUtf8(bytes) {
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    out += B64[(triple >> 18) & 63] + B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? B64[triple & 63] : "=";
  }
  return out;
}

export function base64ToBytes(text) {
  if (typeof text !== "string" || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new Error("Invalid base64 text.");
  }
  const clean = text.replace(/=+$/, "");
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = B64.indexOf(ch);
    if (value < 0) throw new Error("Invalid base64 text.");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

/** PBKDF2 with SHA-256. Returns the derived bytes. */
export async function pbkdf2(secret, salt, iterations, bits = 256) {
  const api = subtle();
  const material = await api.importKey("raw", utf8(secret), "PBKDF2", false, ["deriveBits"]);
  const derived = await api.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    bits,
  );
  return new Uint8Array(derived);
}

/** PBKDF2 key for AES-GCM, used for password-protected backups. */
export async function passwordKey(password, salt, iterations) {
  const api = subtle();
  const material = await api.importKey("raw", utf8(password), "PBKDF2", false, ["deriveKey"]);
  return api.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptAesGcm(key, iv, plainBytes) {
  const result = await subtle().encrypt({ name: "AES-GCM", iv }, key, plainBytes);
  return new Uint8Array(result);
}

export async function decryptAesGcm(key, iv, cipherBytes) {
  const result = await subtle().decrypt({ name: "AES-GCM", iv }, key, cipherBytes);
  return new Uint8Array(result);
}

/** Compare two byte arrays without stopping at the first difference. */
export function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}
