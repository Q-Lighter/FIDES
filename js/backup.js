/**
 * Backup files: build, encode, check, decode and summarise.
 *
 * A backup is one JSON file with all saved data except the PIN and recovery
 * code hashes. It holds the data version and the export date. It can be left
 * plain or protected with a password: PBKDF2 (SHA-256) makes the key and
 * AES-GCM encrypts the file.
 */

import { addDays, isISODate } from "./dates.js";
import { DATA_VERSION } from "./storage.js";
import {
  base64ToBytes,
  bytesToBase64,
  decryptAesGcm,
  encryptAesGcm,
  fromUtf8,
  passwordKey,
  randomBytes,
  utf8,
} from "./crypto.js";

export const BACKUP_FORMAT = "fides-backup";
export const BACKUP_ITERATIONS = 210000;
export const BACKUP_REMINDER_DAYS = 30;
export const BACKUP_KEYS = [
  "createdAt",
  "settings",
  "todos",
  "habits",
  "habitsArchive",
  "moods",
  "reflections",
];

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_ITERATIONS = 1000;
const MAX_ITERATIONS = 2000000;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function damaged() {
  return {
    ok: false,
    code: "damaged",
    reason: "This backup file is damaged or not complete. Nothing was changed.",
  };
}

/** Builds a backup object from the saved document. Never includes security. */
export function buildBackup(state, exportedAt = new Date().toISOString()) {
  const data = {};
  for (const key of BACKUP_KEYS) data[key] = state[key];
  return {
    format: BACKUP_FORMAT,
    version: DATA_VERSION,
    exportedAt,
    encrypted: false,
    data,
  };
}

/** Makes the file text. With a password the data is encrypted with AES-GCM. */
export async function encodeBackup(backup, password = "") {
  const plain = { ...backup, encrypted: false };

  if (!password) return JSON.stringify(plain, null, 2);

  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await passwordKey(password, salt, BACKUP_ITERATIONS);
  const cipher = await encryptAesGcm(key, iv, utf8(JSON.stringify(plain)));

  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: backup.version,
      exportedAt: backup.exportedAt,
      encrypted: true,
      kdf: {
        name: "PBKDF2",
        hash: "SHA-256",
        iterations: BACKUP_ITERATIONS,
        salt: bytesToBase64(salt),
      },
      cipher: {
        name: "AES-GCM",
        iv: bytesToBase64(iv),
        data: bytesToBase64(cipher),
      },
    },
    null,
    2,
  );
}

function validData(data) {
  if (!isPlainObject(data)) return false;
  if (!Array.isArray(data.todos) || !Array.isArray(data.habits) || !Array.isArray(data.habitsArchive)) {
    return false;
  }
  if (!isPlainObject(data.moods) || !isPlainObject(data.reflections) || !isPlainObject(data.settings)) {
    return false;
  }
  return true;
}

function checkCommon(raw) {
  if (!isPlainObject(raw) || raw.format !== BACKUP_FORMAT) {
    return { ok: false, code: "format", reason: "This file is not a FIDES backup." };
  }
  if (!Number.isInteger(raw.version) || raw.version < 1) return damaged();
  if (raw.version > DATA_VERSION) {
    return {
      ok: false,
      code: "newer",
      reason: "This backup comes from a newer version of FIDES. Update the app before you import it.",
    };
  }
  if (typeof raw.exportedAt !== "string" || Number.isNaN(Date.parse(raw.exportedAt))) return damaged();
  return null;
}

function validatePlainBackup(backup) {
  const common = checkCommon(backup);
  if (common) return common;
  if (backup.encrypted === true) return damaged();
  if (!validData(backup.data)) return damaged();
  return { ok: true, backup };
}

/** Reads the file text before asking for a password. Changes nothing. */
export function parseBackupFile(text) {
  if (typeof text !== "string" || text.trim() === "") {
    return { ok: false, code: "damaged", reason: "The file is empty." };
  }

  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      code: "damaged",
      reason: "This file is not a FIDES backup. It may be damaged.",
    };
  }

  const common = checkCommon(raw);
  if (common) return common;

  if (raw.encrypted === true) {
    const kdf = raw.kdf;
    const cipher = raw.cipher;
    const valid =
      isPlainObject(kdf) &&
      kdf.name === "PBKDF2" &&
      kdf.hash === "SHA-256" &&
      Number.isInteger(kdf.iterations) &&
      kdf.iterations >= MIN_ITERATIONS &&
      kdf.iterations <= MAX_ITERATIONS &&
      typeof kdf.salt === "string" &&
      isPlainObject(cipher) &&
      cipher.name === "AES-GCM" &&
      typeof cipher.iv === "string" &&
      typeof cipher.data === "string";
    if (!valid) return damaged();

    try {
      const salt = base64ToBytes(kdf.salt);
      const iv = base64ToBytes(cipher.iv);
      base64ToBytes(cipher.data);
      if (salt.length < 8 || iv.length !== 12) return damaged();
    } catch (error) {
      return damaged();
    }
    return { ok: true, encrypted: true, envelope: raw };
  }

  if (raw.encrypted !== false) return damaged();
  return validatePlainBackup(raw);
}

/** Opens a backup. Needs the password for a protected file. */
export async function decodeBackupFile(text, password = "") {
  const parsed = parseBackupFile(text);
  if (!parsed.ok) return parsed;
  if (!parsed.encrypted) return { ok: true, backup: parsed.backup };

  if (typeof password !== "string" || password === "") {
    return {
      ok: false,
      code: "password-required",
      reason: "This backup is protected with a password. Enter the password to open it.",
    };
  }

  try {
    const envelope = parsed.envelope;
    const salt = base64ToBytes(envelope.kdf.salt);
    const iv = base64ToBytes(envelope.cipher.iv);
    const cipherBytes = base64ToBytes(envelope.cipher.data);
    const key = await passwordKey(password, salt, envelope.kdf.iterations);
    const plainBytes = await decryptAesGcm(key, iv, cipherBytes);

    let plain;
    try {
      plain = JSON.parse(fromUtf8(plainBytes));
    } catch (error) {
      return damaged();
    }
    return validatePlainBackup(plain);
  } catch (error) {
    return {
      ok: false,
      code: "decrypt-failed",
      reason: "That password is wrong, or the file is damaged. Nothing was changed.",
    };
  }
}

/** Counts and date range for the import summary. */
export function summarizeBackup(backup) {
  const data = isPlainObject(backup && backup.data) ? backup.data : {};
  const habits = Array.isArray(data.habits) ? data.habits : [];
  const archived = Array.isArray(data.habitsArchive) ? data.habitsArchive : [];
  const todos = Array.isArray(data.todos) ? data.todos : [];
  const moods = isPlainObject(data.moods) ? Object.keys(data.moods) : [];
  const notes = isPlainObject(data.reflections) ? Object.keys(data.reflections) : [];

  const dates = [];
  const addHabit = (habit) => {
    if (!isPlainObject(habit)) return;
    if (isISODate(habit.createdAt)) dates.push(habit.createdAt);
    if (isPlainObject(habit.ticks)) {
      for (const day of Object.keys(habit.ticks)) if (isISODate(day)) dates.push(day);
    }
    if (Array.isArray(habit.pauses)) {
      for (const pause of habit.pauses) {
        if (pause && isISODate(pause.start)) dates.push(pause.start);
        if (pause && isISODate(pause.end)) dates.push(pause.end);
      }
    }
  };
  for (const habit of habits) addHabit(habit);
  for (const entry of archived) {
    addHabit(entry);
    if (entry && isISODate(entry.removedAt)) dates.push(entry.removedAt);
  }
  for (const todo of todos) {
    if (!isPlainObject(todo)) continue;
    if (isISODate(todo.dueDate)) dates.push(todo.dueDate);
    if (isISODate(todo.doneOn)) dates.push(todo.doneOn);
  }
  for (const day of moods) if (isISODate(day)) dates.push(day);
  for (const week of notes) {
    if (!isISODate(week)) continue;
    dates.push(week);
    dates.push(addDays(week, 6));
  }

  let from = null;
  let to = null;
  for (const iso of dates) {
    if (!from || iso < from) from = iso;
    if (!to || iso > to) to = iso;
  }

  return {
    version: backup.version,
    exportedAt: backup.exportedAt,
    habits: habits.length,
    archived: archived.length,
    todos: todos.length,
    moods: moods.length,
    notes: notes.length,
    from,
    to,
  };
}

/**
 * True when Today should show the backup reminder.
 * Due when there has never been a backup, or the last one was over 30 days
 * ago. Shown at most once a day (tracked with lastPromptOn = today).
 */
export function shouldShowBackupReminder({ lastAt, lastPromptOn, today, nowMs }) {
  if (lastPromptOn === today) return false;
  if (lastAt) {
    const time = Date.parse(lastAt);
    if (Number.isFinite(time) && nowMs - time <= BACKUP_REMINDER_DAYS * DAY_MS) return false;
  }
  return true;
}
