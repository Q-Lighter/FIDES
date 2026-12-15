/**
 * Tests for reminders: settings defaults, next reminder time, the two daily
 * notification payloads, and the storage migration to version 6.
 * Run with: npm test
 */

import test from "node:test";
import assert from "node:assert/strict";

import { DATA_VERSION, storage } from "../js/storage.js";
import {
  DEFAULT_REMINDERS,
  REMINDER_IDS,
  REMINDER_TEXT,
  buildReminderNotifications,
  describeNextReminder,
  isValidTime,
  nextReminder,
  normalizeReminders,
} from "../js/reminders.js";

function at(hour, minute, day = 15) {
  return new Date(2026, 11, day, hour, minute, 0, 0);
}

test("reminders default to off at 08:00 and 21:00, with exact text", () => {
  assert.equal(REMINDER_TEXT, "Time to check in");
  const defaults = normalizeReminders(undefined);
  assert.deepEqual(defaults, {
    morning: { enabled: false, time: "08:00" },
    evening: { enabled: false, time: "21:00" },
  });
  assert.deepEqual(DEFAULT_REMINDERS.morning, { enabled: false, time: "08:00" });
  assert.deepEqual(DEFAULT_REMINDERS.evening, { enabled: false, time: "21:00" });
  assert.equal(buildReminderNotifications({ reminders: defaults }).length, 0);
  assert.equal(describeNextReminder({ reminders: defaults }, at(9, 0)), "Reminders are off.");
});

test("times must be 24-hour HH:MM and bad saved values fall back safely", () => {
  assert.equal(isValidTime("08:00"), true);
  assert.equal(isValidTime("21:00"), true);
  assert.equal(isValidTime("00:00"), true);
  assert.equal(isValidTime("23:59"), true);
  assert.equal(isValidTime("24:00"), false);
  assert.equal(isValidTime("8:00"), false);
  assert.equal(isValidTime("08:60"), false);
  assert.equal(isValidTime(""), false);
  assert.equal(isValidTime(null), false);

  const fixed = normalizeReminders({
    morning: { enabled: true, time: "6:30" },
    evening: { enabled: "yes", time: "22:15" },
  });
  assert.equal(fixed.morning.enabled, true);
  assert.equal(fixed.morning.time, "08:00");
  assert.equal(fixed.evening.enabled, false);
  assert.equal(fixed.evening.time, "22:15");
});

test("next reminder picks the earliest enabled reminder, today or tomorrow", () => {
  const both = {
    reminders: {
      morning: { enabled: true, time: "08:00" },
      evening: { enabled: true, time: "21:00" },
    },
  };

  assert.equal(describeNextReminder(both, at(7, 59)), "Next reminder: today at 08:00");
  // At the exact time the reminder is due, so the next one is 21:00 or tomorrow.
  assert.equal(describeNextReminder(both, at(8, 0)), "Next reminder: today at 21:00");
  assert.equal(describeNextReminder(both, at(12, 0)), "Next reminder: today at 21:00");
  assert.equal(describeNextReminder(both, at(20, 59)), "Next reminder: today at 21:00");
  assert.equal(describeNextReminder(both, at(21, 0)), "Next reminder: tomorrow at 08:00");
  assert.equal(describeNextReminder(both, at(23, 59)), "Next reminder: tomorrow at 08:00");

  // Turning one off leaves the other one.
  const eveningOnly = {
    reminders: {
      morning: { enabled: false, time: "08:00" },
      evening: { enabled: true, time: "21:00" },
    },
  };
  assert.equal(describeNextReminder(eveningOnly, at(9, 0)), "Next reminder: today at 21:00");
  assert.equal(describeNextReminder(eveningOnly, at(22, 0)), "Next reminder: tomorrow at 21:00");
  assert.equal(nextReminder({ reminders: { morning: { enabled: false } } }, at(9, 0)), null);

  // Changed times take effect in the next reminder straight away.
  const changed = {
    reminders: {
      morning: { enabled: true, time: "06:45" },
      evening: { enabled: true, time: "20:10" },
    },
  };
  assert.equal(describeNextReminder(changed, at(6, 0)), "Next reminder: today at 06:45");
  assert.equal(describeNextReminder(changed, at(19, 0)), "Next reminder: today at 20:10");

  // A month boundary works with local dates.
  const nextMonth = nextReminder(both, new Date(2026, 11, 31, 22, 0));
  assert.equal(nextMonth.key, "morning");
  assert.equal(nextMonth.at.getFullYear(), 2027);
  assert.equal(nextMonth.at.getMonth(), 0);
  assert.equal(nextMonth.at.getDate(), 1);
  assert.equal(nextMonth.today, false);
});

test("both reminders use exactly 'Time to check in' and switch between exact and approximate", () => {
  const settings = {
    reminders: {
      morning: { enabled: true, time: "08:00" },
      evening: { enabled: true, time: "21:00" },
    },
  };

  const exact = buildReminderNotifications(settings, { exact: true });
  assert.equal(exact.length, 2);
  assert.deepEqual(exact.map((item) => item.id), [REMINDER_IDS.morning, REMINDER_IDS.evening]);
  for (const item of exact) {
    assert.equal(item.title, "Time to check in");
    assert.equal("body" in item, false);
    assert.equal(item.isExactNotification, true);
    assert.equal(item.schedule.allowWhileIdle, true);
    assert.equal("repeats" in item.schedule, false);
  }
  assert.deepEqual(exact[0].schedule.on, { hour: 8, minute: 0 });
  assert.deepEqual(exact[1].schedule.on, { hour: 21, minute: 0 });

  // The evening reminder is scheduled the same way, whether or not work is done.
  const approximate = buildReminderNotifications(settings, { exact: false });
  assert.equal(approximate.length, 2);
  assert.equal(approximate.every((item) => item.isExactNotification === false), true);

  // Only enabled reminders are scheduled.
  const morningOnly = buildReminderNotifications({
    reminders: {
      morning: { enabled: true, time: "07:30" },
      evening: { enabled: false, time: "21:00" },
    },
  });
  assert.equal(morningOnly.length, 1);
  assert.equal(morningOnly[0].id, REMINDER_IDS.morning);
  assert.deepEqual(morningOnly[0].schedule.on, { hour: 7, minute: 30 });
});

test("storage version 6 adds reminders on migration and keeps saved settings", () => {
  assert.equal(DATA_VERSION, 6);

  storage.resetAll();
  assert.deepEqual(storage.get("settings.reminders"), {
    morning: { enabled: false, time: "08:00" },
    evening: { enabled: false, time: "21:00" },
  });

  // A version 5 document has no reminders yet. It migrates and keeps its theme.
  const oldData = {
    version: 5,
    createdAt: "2026-11-01T09:00:00.000Z",
    settings: { theme: "dark" },
    todos: [],
    habits: [],
    habitsArchive: [],
    moods: {},
    reflections: {},
  };
  const result = storage.importData(oldData);
  assert.equal(result.ok, true);
  assert.equal(storage.get("version"), 6);
  assert.equal(storage.get("settings.theme"), "dark");
  assert.equal(storage.get("settings.reminders.morning.time"), "08:00");
  assert.equal(storage.get("settings.reminders.evening.enabled"), false);

  // Saved reminder settings round-trip through storage.
  storage.set("settings.reminders", {
    morning: { enabled: true, time: "07:15" },
    evening: { enabled: false, time: "21:30" },
  });
  assert.deepEqual(storage.get("settings.reminders"), {
    morning: { enabled: true, time: "07:15" },
    evening: { enabled: false, time: "21:30" },
  });
});
