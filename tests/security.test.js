/**
 * Tests for PIN hashing, the wrong-PIN wait, recovery codes and reset.
 * Run with: npm test   (or TZ=Europe/London node --test tests/*.test.js)
 */

import test from "node:test";
import assert from "node:assert/strict";

import { base64ToBytes, bytesToBase64, pbkdf2 } from "../js/crypto.js";
import {
  PIN_ITERATIONS,
  afterWrongAttempt,
  freshGuard,
  generateRecoveryCode,
  makePinRecord,
  makeRecoveryRecord,
  normalizeRecoveryCode,
  pinProblem,
  verifyPin,
  verifyRecovery,
  waitMessage,
  waitRemaining,
} from "../js/pin.js";
import { DATA_VERSION, storage } from "../js/storage.js";

const RECOVERY_ALPHABET = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

test("PIN rules: 4 to 6 digits", () => {
  assert.equal(pinProblem("1234"), null);
  assert.equal(pinProblem("123456"), null);
  assert.equal(pinProblem("123"), "Use 4 to 6 digits.");
  assert.equal(pinProblem("1234567"), "Use 4 to 6 digits.");
  assert.equal(pinProblem("12a4"), "Use digits only.");
  assert.equal(pinProblem(""), "Enter a PIN.");
});

test("PIN hashing: salted PBKDF2 with Web Crypto, never the PIN itself", async () => {
  const a = await makePinRecord("1234");
  const b = await makePinRecord("1234");

  // Fresh salt every time: the same PIN gives two different hashes.
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.equal(a.iterations, PIN_ITERATIONS);
  assert.equal(JSON.stringify(a).includes("1234"), false);
  assert.equal(Object.keys(a).sort().join(","), "hash,iterations,salt");

  assert.equal(await verifyPin("1234", a), true);
  assert.equal(await verifyPin("1234", b), true);
  assert.equal(await verifyPin("4321", a), false);

  // The hash is PBKDF2-SHA256 over the salt with the stored iteration count.
  const direct = await pbkdf2("1234", base64ToBytes(a.salt), a.iterations, 256);
  assert.equal(bytesToBase64(direct), a.hash);

  assert.equal(await verifyPin("1234", null), false);
  assert.equal(await verifyPin("1234", { salt: "not base64", hash: a.hash, iterations: 1 }), false);
});

test("wrong PIN wait starts after 5 tries and grows each time", () => {
  let guard = freshGuard();
  const t0 = 1_000_000_000_000;

  for (let i = 0; i < 4; i += 1) {
    guard = afterWrongAttempt(guard, t0);
    assert.equal(guard.fails, i + 1);
    assert.equal(guard.waits, 0);
    assert.equal(waitRemaining(guard, t0), 0);
  }

  // 5th wrong try in a row: a 30 second wait.
  guard = afterWrongAttempt(guard, t0);
  assert.equal(guard.fails, 0);
  assert.equal(guard.waits, 1);
  assert.equal(waitRemaining(guard, t0), 30000);
  assert.equal(waitMessage(waitRemaining(guard, t0)), "Try again in 30 seconds.");

  // Tries during the wait do not change anything.
  const duringWait = afterWrongAttempt(guard, t0 + 5000);
  assert.deepEqual(duringWait, guard);
  assert.equal(waitRemaining(duringWait, t0 + 5000), 25000);

  // Next 5 wrong tries: the wait doubles to 60 seconds.
  const t1 = t0 + 30000;
  assert.equal(waitRemaining(guard, t1), 0);
  let second = guard;
  for (let i = 0; i < 5; i += 1) second = afterWrongAttempt(second, t1);
  assert.equal(second.waits, 2);
  assert.equal(waitRemaining(second, t1), 60000);
  assert.equal(waitMessage(60000), "Try again in 1 minute.");

  // Then 120 seconds, then 240 seconds.
  const t2 = t1 + 60000;
  let third = second;
  for (let i = 0; i < 5; i += 1) third = afterWrongAttempt(third, t2);
  assert.equal(waitRemaining(third, t2), 120000);

  const t3 = t2 + 120000;
  let fourth = third;
  for (let i = 0; i < 5; i += 1) fourth = afterWrongAttempt(fourth, t3);
  assert.equal(waitRemaining(fourth, t3), 240000);

  // A correct PIN clears the count and the wait growth.
  assert.deepEqual(freshGuard(), { fails: 0, waits: 0, lockedUntil: 0 });
});

test("recovery code: shown once, hashed, then sets a new PIN and a new code", async () => {
  const code1 = generateRecoveryCode();
  assert.match(code1, /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const raw1 = normalizeRecoveryCode(code1);
  assert.equal(raw1.length, 12);
  assert.equal(
    raw1.split("").every((letter) => RECOVERY_ALPHABET.includes(letter)),
    true,
  );

  const record1 = await makeRecoveryRecord(code1);
  assert.equal(JSON.stringify(record1).includes(raw1), false);
  assert.equal(JSON.stringify(record1).includes(code1), false);

  // The code is accepted with or without dashes, in any letter case.
  assert.equal(await verifyRecovery(code1, record1), true);
  assert.equal(await verifyRecovery(code1.toLowerCase().replace(/-/g, " "), record1), true);
  assert.equal(await verifyRecovery("AAAA-BBBB-CCCC", record1), false);
  assert.equal(await verifyRecovery("TOO-SHORT", record1), false);

  // Entering the code lets the user set a new PIN and get a new recovery code.
  const newPin = await makePinRecord("4321");
  const code2 = generateRecoveryCode();
  const newRecovery = await makeRecoveryRecord(code2);
  const updatedSecurity = {
    pin: newPin,
    recovery: newRecovery,
    guard: freshGuard(),
    backup: { lastAt: null, lastPromptOn: null },
  };

  assert.notEqual(code1, code2);
  assert.equal(await verifyPin("4321", updatedSecurity.pin), true);
  assert.equal(await verifyPin("1234", updatedSecurity.pin), false);
  // The old code no longer works. The new code does.
  assert.equal(await verifyRecovery(code1, updatedSecurity.recovery), false);
  assert.equal(await verifyRecovery(code2, updatedSecurity.recovery), true);
});

test("reset app erases all data, the PIN and the recovery code", () => {
  storage.resetAll();
  storage.set("todos", [
    { id: "t1", title: "Test", dueDate: null, doneOn: null, createdAt: "2026-12-15T09:00:00.000Z" },
  ]);
  storage.set("moods", { "2026-12-15": "good" });
  storage.set("reflections", { "2026-12-14": "A note" });
  storage.set("security", {
    pin: { salt: "c2FsdA==", hash: "aGFzaA==", iterations: 1 },
    recovery: { salt: "c2FsdA==", hash: "aGFzaA==", iterations: 1 },
    guard: { fails: 2, waits: 1, lockedUntil: 0 },
    backup: { lastAt: "2026-12-01T10:00:00.000Z", lastPromptOn: "2026-12-15" },
  });
  assert.equal(storage.get("todos").length, 1);

  const fresh = storage.resetAll();
  assert.equal(fresh.version, DATA_VERSION);
  assert.deepEqual(fresh.todos, []);
  assert.deepEqual(fresh.habits, []);
  assert.deepEqual(fresh.habitsArchive, []);
  assert.deepEqual(fresh.moods, {});
  assert.deepEqual(fresh.reflections, {});
  assert.equal(fresh.security.pin, null);
  assert.equal(fresh.security.recovery, null);
  assert.deepEqual(fresh.security.guard, freshGuard());
  assert.equal(fresh.security.backup.lastAt, null);
  assert.equal(fresh.security.backup.lastPromptOn, null);
});
