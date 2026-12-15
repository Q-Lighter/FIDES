/**
 * PIN and recovery code rules.
 *
 * The PIN and the recovery code are never saved. Only a salted PBKDF2 hash
 * with the browser's Web Crypto is kept, as { salt, hash, iterations } in
 * base64. The wrong-PIN wait is a small, testable state machine.
 */

import {
  base64ToBytes,
  bytesToBase64,
  equalBytes,
  pbkdf2,
  randomBytes,
} from "./crypto.js";

export const PIN_MIN = 4;
export const PIN_MAX = 6;
export const MAX_TRIES = 5;
/** Wait in seconds after each block of 5 wrong tries. Each wait is longer. */
export const WAIT_STEPS = [30, 60, 120, 240, 480, 900];
export const PIN_ITERATIONS = 210000;
export const RECOVERY_ITERATIONS = 210000;

const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789"; // no I, L, O, U, 0, 1
const RECOVERY_LENGTH = 12;

/* ---------- PIN rules ---------- */

/** @returns {string|null} A plain message when the PIN is not allowed. */
export function pinProblem(pin) {
  if (typeof pin !== "string" || pin.length === 0) return "Enter a PIN.";
  if (!/^\d+$/.test(pin)) return "Use digits only.";
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) {
    return `Use ${PIN_MIN} to ${PIN_MAX} digits.`;
  }
  return null;
}

/* ---------- Recovery code ---------- */

/** A code like "K7MP-QX4T-W9NR". */
export function generateRecoveryCode() {
  let raw = "";
  const limit = Math.floor(256 / RECOVERY_ALPHABET.length) * RECOVERY_ALPHABET.length;
  while (raw.length < RECOVERY_LENGTH) {
    for (const byte of randomBytes(RECOVERY_LENGTH)) {
      if (raw.length >= RECOVERY_LENGTH) break;
      if (byte >= limit) continue;
      raw += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
    }
  }
  return raw.match(/.{1,4}/g).join("-");
}

/** Upper case, with dashes and spaces removed. */
export function normalizeRecoveryCode(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/* ---------- Hashing ---------- */

async function makeHashRecord(secret, iterations) {
  const salt = randomBytes(16);
  const hash = await pbkdf2(secret, salt, iterations, 256);
  return { salt: bytesToBase64(salt), hash: bytesToBase64(hash), iterations };
}

export async function makePinRecord(pin, iterations = PIN_ITERATIONS) {
  return makeHashRecord(pin, iterations);
}

export async function makeRecoveryRecord(code, iterations = RECOVERY_ITERATIONS) {
  return makeHashRecord(normalizeRecoveryCode(code), iterations);
}

export async function verifySecret(secret, record) {
  if (!record || typeof record.salt !== "string" || typeof record.hash !== "string") return false;
  const iterations = record.iterations;
  if (!Number.isInteger(iterations) || iterations <= 0) return false;

  try {
    const computed = await pbkdf2(secret, base64ToBytes(record.salt), iterations, 256);
    const expected = base64ToBytes(record.hash);
    return equalBytes(computed, expected);
  } catch (error) {
    return false;
  }
}

export function verifyPin(pin, record) {
  if (typeof pin !== "string") return Promise.resolve(false);
  return verifySecret(pin, record);
}

export function verifyRecovery(code, record) {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_LENGTH) return Promise.resolve(false);
  return verifySecret(normalized, record);
}

/* ---------- Wrong PIN wait ---------- */

export function freshGuard() {
  return { fails: 0, waits: 0, lockedUntil: 0 };
}

export function normalizeGuard(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    fails: Number.isInteger(value.fails) && value.fails >= 0 && value.fails < MAX_TRIES ? value.fails : 0,
    waits: Number.isInteger(value.waits) && value.waits >= 0 ? value.waits : 0,
    lockedUntil: Number.isFinite(value.lockedUntil) && value.lockedUntil > 0 ? value.lockedUntil : 0,
  };
}

/** Milliseconds left to wait, or 0. */
export function waitRemaining(guard, nowMs) {
  return Math.max(0, normalizeGuard(guard).lockedUntil - nowMs);
}

/**
 * Counts one wrong try. On the 5th wrong try in a row a wait starts.
 * The wait grows for each new block of wrong tries.
 */
export function afterWrongAttempt(guard, nowMs) {
  const base = normalizeGuard(guard);
  if (waitRemaining(base, nowMs) > 0) return base;

  const fails = base.fails + 1;
  if (fails < MAX_TRIES) return { ...base, fails };

  const waitSeconds = WAIT_STEPS[Math.min(base.waits, WAIT_STEPS.length - 1)];
  return { fails: 0, waits: base.waits + 1, lockedUntil: nowMs + waitSeconds * 1000 };
}

/** Calm text for the wait, for example "Try again in 30 seconds." */
export function waitMessage(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `Try again in ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
  const minutes = Math.ceil(seconds / 60);
  return `Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}
