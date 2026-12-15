/**
 * Tests for backup export and import: plain, password-protected, damaged
 * files, wrong passwords, newer versions, summary and the backup reminder.
 * Run with: npm test   (or TZ=Europe/London node --test tests/*.test.js)
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DATA_VERSION, storage } from "../js/storage.js";
import { freshGuard, makePinRecord } from "../js/pin.js";
import {
  BACKUP_FORMAT,
  BACKUP_ITERATIONS,
  buildBackup,
  decodeBackupFile,
  encodeBackup,
  parseBackupFile,
  shouldShowBackupReminder,
  summarizeBackup,
} from "../js/backup.js";

function sampleState() {
  return {
    version: 6,
    createdAt: "2026-11-01T09:00:00.000Z",
    settings: { theme: "dark" },
    todos: [
      { id: "t1", title: "Call", dueDate: "2026-12-16", doneOn: null, createdAt: "2026-12-10T09:00:00.000Z" },
      { id: "t2", title: "Shop", dueDate: null, doneOn: "2026-12-14", createdAt: "2026-12-01T09:00:00.000Z" },
    ],
    habits: [
      {
        id: "h1",
        name: "Read",
        createdAt: "2026-12-01",
        dueDays: [{ since: "2026-12-01", days: [1, 2, 3, 4, 5, 6, 7] }],
        ticks: { "2026-12-01": true, "2026-12-02": true, "2026-12-14": true },
        pauses: [{ start: "2026-12-05", end: "2026-12-07" }],
        streakStart: "2026-12-01",
        bestFloor: 0,
      },
    ],
    habitsArchive: [
      {
        id: "h0",
        name: "Old",
        createdAt: "2026-11-10",
        dueDays: [{ since: "2026-11-10", days: [1] }],
        ticks: { "2026-11-10": true },
        pauses: [],
        streakStart: "2026-11-10",
        bestFloor: 0,
        removedAt: "2026-11-20",
        currentStreak: 0,
        bestStreak: 1,
      },
    ],
    moods: { "2026-12-14": "good", "2026-12-15": "great" },
    reflections: { "2026-12-07": "Note text" },
    security: {
      pin: { salt: "c2FsdA==", hash: "aGFzaA==", iterations: 1 },
      recovery: { salt: "c2FsdA==", hash: "aGFzaA==", iterations: 1 },
      guard: freshGuard(),
      backup: { lastAt: "2026-12-01T10:00:00.000Z", lastPromptOn: "2026-12-15" },
    },
  };
}

test("plain backup: one file with everything except PIN and recovery hashes", async () => {
  const state = sampleState();
  const backup = buildBackup(state, "2026-12-15T10:00:00.000Z");

  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.version, DATA_VERSION);
  assert.equal(backup.exportedAt, "2026-12-15T10:00:00.000Z");
  assert.equal(backup.encrypted, false);

  const text = await encodeBackup(backup, "");
  const raw = JSON.parse(text);
  assert.equal(raw.encrypted, false);
  assert.equal(raw.version, DATA_VERSION);
  assert.equal(raw.exportedAt, "2026-12-15T10:00:00.000Z");
  // The PIN and recovery hashes are not in the file.
  assert.equal("security" in raw, false);
  assert.equal("security" in raw.data, false);
  assert.equal(text.includes("c2FsdA=="), false);

  const decoded = await decodeBackupFile(text, "");
  assert.equal(decoded.ok, true);
  assert.deepEqual(decoded.backup.data, {
    createdAt: state.createdAt,
    settings: state.settings,
    todos: state.todos,
    habits: state.habits,
    habitsArchive: state.habitsArchive,
    moods: state.moods,
    reflections: state.reflections,
  });
});

test("backup summary shows counts, dates and the export date", () => {
  const backup = buildBackup(sampleState(), "2026-12-15T10:00:00.000Z");
  const summary = summarizeBackup(backup);

  assert.equal(summary.version, DATA_VERSION);
  assert.equal(summary.exportedAt, "2026-12-15T10:00:00.000Z");
  assert.equal(summary.habits, 1);
  assert.equal(summary.archived, 1);
  assert.equal(summary.todos, 2);
  assert.equal(summary.moods, 2);
  assert.equal(summary.notes, 1);
  assert.equal(summary.from, "2026-11-10");
  assert.equal(summary.to, "2026-12-16");
});

test("password-protected backup uses PBKDF2 and AES-GCM and needs the password", async () => {
  const backup = buildBackup(sampleState(), "2026-12-15T10:00:00.000Z");
  const text = await encodeBackup(backup, "correct horse battery");
  const raw = JSON.parse(text);

  // The data is encrypted, not just wrapped: no names or notes are readable.
  assert.equal(text.includes("Read"), false);
  assert.equal(text.includes("Note text"), false);
  assert.equal(text.includes("Call"), false);

  assert.equal(raw.format, BACKUP_FORMAT);
  assert.equal(raw.version, DATA_VERSION);
  assert.equal(raw.encrypted, true);
  assert.equal(raw.kdf.name, "PBKDF2");
  assert.equal(raw.kdf.hash, "SHA-256");
  assert.equal(raw.kdf.iterations, BACKUP_ITERATIONS);
  assert.equal(raw.cipher.name, "AES-GCM");
  assert.equal(raw.cipher.iv.length > 0, true);
  assert.equal("data" in raw, false);

  const needPassword = await decodeBackupFile(text, "");
  assert.equal(needPassword.ok, false);
  assert.equal(needPassword.code, "password-required");

  const wrong = await decodeBackupFile(text, "wrong password");
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, "decrypt-failed");
  assert.match(wrong.reason, /password is wrong/i);

  const good = await decodeBackupFile(text, "correct horse battery");
  assert.equal(good.ok, true);
  assert.deepEqual(good.backup.data, backup.data);

  // A fresh salt and IV every time, so the same backup gives different files.
  const again = await encodeBackup(backup, "correct horse battery");
  assert.notEqual(again, text);
});

test("damaged files and wrong versions are refused before anything changes", async () => {
  const backup = buildBackup(sampleState(), "2026-12-15T10:00:00.000Z");

  const brokenJson = parseBackupFile('{"format":"fides-backup","version":5,');
  assert.equal(brokenJson.ok, false);
  assert.equal(brokenJson.code, "damaged");

  const empty = parseBackupFile("");
  assert.equal(empty.ok, false);

  const notBackup = parseBackupFile(JSON.stringify({ hello: "world" }));
  assert.equal(notBackup.ok, false);
  assert.equal(notBackup.code, "format");

  const noData = { ...backup };
  delete noData.data;
  assert.equal(parseBackupFile(JSON.stringify(noData)).ok, false);

  const badHabits = { ...backup, data: { ...backup.data, habits: "not a list" } };
  assert.equal(parseBackupFile(JSON.stringify(badHabits)).ok, false);

  const future = { ...backup, version: DATA_VERSION + 1 };
  const futureResult = parseBackupFile(JSON.stringify(future));
  assert.equal(futureResult.ok, false);
  assert.equal(futureResult.code, "newer");

  // A protected backup with missing or bad encryption fields.
  const encrypted = JSON.parse(await encodeBackup(backup, "pw"));
  const missingCipher = { ...encrypted };
  delete missingCipher.cipher;
  assert.equal(parseBackupFile(JSON.stringify(missingCipher)).code, "damaged");

  const badIterations = { ...encrypted, kdf: { ...encrypted.kdf, iterations: 999999999 } };
  assert.equal(parseBackupFile(JSON.stringify(badIterations)).code, "damaged");

  const badCipherText = JSON.parse(JSON.stringify(encrypted));
  badCipherText.cipher.data = "AAAA";
  const failed = await decodeBackupFile(JSON.stringify(badCipherText), "pw");
  assert.equal(failed.ok, false);
});

test("importing replaces current data, keeps the device PIN, and migrates old versions", async () => {
  storage.resetAll();
  const pin = await makePinRecord("1234", 1000);
  const recovery = { salt: "c2FsdA==", hash: "aGFzaA==", iterations: 1 };
  storage.set("security", {
    pin,
    recovery,
    guard: freshGuard(),
    backup: { lastAt: "2026-12-01T10:00:00.000Z", lastPromptOn: "2026-12-15" },
  });
  storage.set("todos", [
    { id: "old", title: "Old task", dueDate: null, doneOn: null, createdAt: "2026-12-01T00:00:00.000Z" },
  ]);
  storage.set("moods", { "2026-12-01": "numb" });

  // Plain file: export, decode, import.
  const backup = buildBackup(sampleState(), "2026-12-15T10:00:00.000Z");
  const plainDecoded = await decodeBackupFile(await encodeBackup(backup, ""), "");
  assert.equal(plainDecoded.ok, true);
  const plainResult = storage.importData({
    ...plainDecoded.backup.data,
    version: plainDecoded.backup.version,
  });
  assert.equal(plainResult.ok, true);

  let saved = storage.state();
  assert.deepEqual(saved.todos.map((todo) => todo.id), ["t1", "t2"]);
  assert.deepEqual(saved.habits.map((habit) => habit.id), ["h1"]);
  assert.deepEqual(saved.habitsArchive.map((habit) => habit.id), ["h0"]);
  assert.deepEqual(saved.moods, sampleState().moods);
  assert.deepEqual(saved.reflections, sampleState().reflections);
  assert.equal(saved.settings.theme, "dark");
  assert.equal(saved.security.pin.hash, pin.hash);
  assert.deepEqual(saved.security.recovery, recovery);
  assert.equal(saved.security.backup.lastAt, "2026-12-01T10:00:00.000Z");

  // Password-protected file: export, decode with the password, import.
  const protectedText = await encodeBackup(buildBackup(sampleState(), "2026-12-16T08:00:00.000Z"), "pw");
  const protectedDecoded = await decodeBackupFile(protectedText, "pw");
  assert.equal(protectedDecoded.ok, true);
  const protectedResult = storage.importData({
    ...protectedDecoded.backup.data,
    version: protectedDecoded.backup.version,
  });
  assert.equal(protectedResult.ok, true);
  assert.equal(storage.get("todos").length, 2);

  // An older (version 4) backup has no security and is migrated on import.
  const oldData = { ...sampleState(), version: 4 };
  delete oldData.security;
  const oldResult = storage.importData(oldData);
  assert.equal(oldResult.ok, true);
  assert.equal(storage.get("version"), DATA_VERSION);
  assert.equal(storage.get("habits").length, 1);

  // A newer version is refused and changes nothing.
  const before = storage.state();
  const newerResult = storage.importData({ ...sampleState(), version: DATA_VERSION + 1 });
  assert.equal(newerResult.ok, false);
  assert.deepEqual(storage.state(), before);

  // Bad data is refused and changes nothing.
  const badResult = storage.importData(null);
  assert.equal(badResult.ok, false);
  assert.deepEqual(storage.state(), before);
});

test("backup reminder: due after 30 days or never, at most once a day", () => {
  const today = "2026-12-15";
  const now = Date.parse("2026-12-15T10:00:00.000Z");

  // Never backed up: due.
  assert.equal(shouldShowBackupReminder({ lastAt: null, lastPromptOn: null, today, nowMs: now }), true);
  // Already shown today: not again today.
  assert.equal(shouldShowBackupReminder({ lastAt: null, lastPromptOn: today, today, nowMs: now }), false);
  // Shown yesterday and still no backup: due again today.
  assert.equal(
    shouldShowBackupReminder({ lastAt: null, lastPromptOn: "2026-12-14", today, nowMs: now }),
    true,
  );
  // Recent backup: not due.
  assert.equal(
    shouldShowBackupReminder({ lastAt: "2026-12-01T10:00:00.000Z", lastPromptOn: null, today, nowMs: now }),
    false,
  );
  // Exactly 30 days ago is not "over 30 days".
  assert.equal(
    shouldShowBackupReminder({ lastAt: "2026-11-15T10:00:00.000Z", lastPromptOn: null, today, nowMs: now }),
    false,
  );
  // Over 30 days ago: due.
  assert.equal(
    shouldShowBackupReminder({ lastAt: "2026-11-14T10:00:00.000Z", lastPromptOn: null, today, nowMs: now }),
    true,
  );
});
