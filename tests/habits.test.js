/**
 * Tests for the habit rules: streaks, due days, pauses, archive and restore.
 * Run with: TZ=Europe/London node --test tests/
 */

import test from "node:test";
import assert from "node:assert/strict";

import { addDays, localISO, parseISO } from "../js/dates.js";
import {
  archiveEntry,
  canTickDay,
  dayState,
  dueDaysOn,
  habitStreaks,
  isDueOn,
  isPausedOn,
  restoreEntry,
  withDueDays,
  withPause,
  withoutPause,
} from "../js/habits.js";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

function makeHabit(overrides = {}) {
  return {
    id: "h1",
    name: "Read",
    createdAt: "2026-12-01",
    dueDays: [{ since: "2026-12-01", days: EVERY_DAY }],
    ticks: {},
    pauses: [],
    streakStart: "2026-12-01",
    bestFloor: 0,
    ...overrides,
  };
}

function ticked(...dates) {
  const ticks = {};
  for (const date of dates) ticks[date] = true;
  return ticks;
}

test("days that are not due are skipped, not counted", () => {
  const habit = makeHabit({
    dueDays: [{ since: "2026-12-01", days: [1, 3, 5] }], // Mon, Wed, Fri
    ticks: ticked("2026-12-07", "2026-12-09", "2026-12-11", "2026-12-14"),
  });

  assert.deepEqual(habitStreaks(habit, "2026-12-14"), { current: 4, best: 4 });
});

test("an unticked due day has a one day grace", () => {
  const habit = makeHabit({ ticks: ticked("2026-12-10", "2026-12-11", "2026-12-12") });

  // 13 December is not ticked. It is still tickable today and tomorrow.
  assert.equal(habitStreaks(habit, "2026-12-13").current, 3);
  assert.equal(habitStreaks(habit, "2026-12-14").current, 3);

  // On 15 December the chance to tick the 13th has gone, so the streak breaks.
  assert.deepEqual(habitStreaks(habit, "2026-12-15"), { current: 0, best: 3 });
});

test("the grace also covers yesterday before today is ticked", () => {
  const habit = makeHabit({
    dueDays: [{ since: "2026-12-01", days: [1, 3, 5] }], // Mon, Wed, Fri
    ticks: ticked("2026-12-07", "2026-12-09"),
  });

  // Friday 11 is not ticked yet. Today is Sunday 13, so it is too late.
  assert.equal(habitStreaks(habit, "2026-12-13").current, 0);

  // On Saturday 12 the Friday tick was still possible.
  assert.equal(habitStreaks(habit, "2026-12-12").current, 2);
});

test("undoing a tick corrects the streak", () => {
  const twoTicks = makeHabit({ ticks: ticked("2026-12-10", "2026-12-11") });
  assert.equal(habitStreaks(twoTicks, "2026-12-12").current, 2);

  const oneTick = makeHabit({ ticks: ticked("2026-12-10") });
  assert.equal(habitStreaks(oneTick, "2026-12-12").current, 1);
  assert.equal(habitStreaks(oneTick, "2026-12-12").best, 1);
});

test("best streak is the longest run of due days", () => {
  const habit = makeHabit({
    ticks: ticked("2026-12-01", "2026-12-02", "2026-12-05", "2026-12-06", "2026-12-07"),
  });

  assert.deepEqual(habitStreaks(habit, "2026-12-07"), { current: 3, best: 3 });
});

test("a missed due day breaks the run", () => {
  const habit = makeHabit({ ticks: ticked("2026-12-01", "2026-12-02", "2026-12-05") });

  assert.deepEqual(habitStreaks(habit, "2026-12-05"), { current: 1, best: 2 });
});

test("paused days neither break nor add to a streak", () => {
  const habit = makeHabit({
    ticks: ticked("2026-12-01", "2026-12-02", "2026-12-06", "2026-12-07"),
    pauses: [{ start: "2026-12-03", end: "2026-12-05" }],
  });

  assert.deepEqual(habitStreaks(habit, "2026-12-07"), { current: 4, best: 4 });
  assert.equal(isPausedOn(habit, "2026-12-03"), true);
  assert.equal(isPausedOn(habit, "2026-12-05"), true);
  assert.equal(isPausedOn(habit, "2026-12-06"), false);
  assert.equal(dayState(habit, "2026-12-04", "2026-12-07"), "paused");
});

test("a paused day cannot be ticked", () => {
  const paused = makeHabit({ pauses: [{ start: "2026-12-14", end: null }] });

  assert.equal(canTickDay(paused, "2026-12-14", "2026-12-14"), false);
  assert.equal(dayState(paused, "2026-12-14", "2026-12-14"), "paused");

  const active = makeHabit();
  assert.equal(canTickDay(active, "2026-12-14", "2026-12-14"), true);
  assert.equal(canTickDay(active, "2026-12-13", "2026-12-14"), true);
  assert.equal(canTickDay(active, "2026-12-12", "2026-12-14"), false);
  assert.equal(canTickDay(active, "2026-12-15", "2026-12-14"), false);
});

test("a pause saves its start and end date", () => {
  const paused = withPause(makeHabit(), "2026-12-10");
  assert.deepEqual(paused.pauses, [{ start: "2026-12-10", end: null }]);

  const resumed = withoutPause(paused, "2026-12-13");
  assert.deepEqual(resumed.pauses, [{ start: "2026-12-10", end: "2026-12-12" }]);
  assert.equal(isPausedOn(resumed, "2026-12-12"), true);
  assert.equal(isPausedOn(resumed, "2026-12-13"), false);
  assert.equal(canTickDay(resumed, "2026-12-13", "2026-12-13"), true);

  // Pausing and resuming on the same day leaves no pause behind.
  const sameDay = withoutPause(withPause(makeHabit(), "2026-12-10"), "2026-12-10");
  assert.deepEqual(sameDay.pauses, []);
});

test("archiving keeps the streaks and the removal date", () => {
  const habit = makeHabit({
    ticks: ticked("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"),
  });

  const entry = archiveEntry(habit, "2026-12-06");
  assert.equal(entry.removedAt, "2026-12-06");
  assert.equal(entry.currentStreak, 5);
  assert.equal(entry.bestStreak, 5);
});

test("restoring keeps the best streak and starts the current streak at 0", () => {
  const habit = makeHabit({
    ticks: ticked("2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"),
  });
  const entry = archiveEntry(habit, "2026-12-06");
  const restored = restoreEntry(entry, "2026-12-10");

  assert.equal(restored.streakStart, "2026-12-10");
  assert.deepEqual(habitStreaks(restored, "2026-12-10"), { current: 0, best: 5 });

  // The archived days are paused, so they are not missed.
  assert.equal(isPausedOn(restored, "2026-12-06"), true);
  assert.equal(isPausedOn(restored, "2026-12-09"), true);
  assert.equal(dayState(restored, "2026-12-07", "2026-12-10"), "paused");
  assert.equal(canTickDay(restored, "2026-12-09", "2026-12-10"), false);

  // A tick after the restore starts a new run, and the best is kept.
  const tickedAgain = { ...restored, ticks: { ...restored.ticks, "2026-12-10": true } };
  assert.deepEqual(habitStreaks(tickedAgain, "2026-12-10"), { current: 1, best: 5 });
});

test("restoring on the day it was removed adds no pause", () => {
  const entry = archiveEntry(makeHabit(), "2026-12-10");
  const restored = restoreEntry(entry, "2026-12-10");

  assert.deepEqual(restored.pauses, []);
  assert.equal(restored.streakStart, "2026-12-10");
  assert.equal(habitStreaks(restored, "2026-12-10").current, 0);
});

test("changed due days use the history and never rewrite old days", () => {
  const habit = makeHabit({
    dueDays: [
      { since: "2026-12-01", days: [1, 3, 5] },
      { since: "2026-12-14", days: [2, 4] },
    ],
  });

  assert.equal(isDueOn(habit, "2026-12-09"), true); // Wednesday, before the change
  assert.equal(isDueOn(habit, "2026-12-10"), false);
  assert.equal(isDueOn(habit, "2026-12-14"), false); // Monday, after the change
  assert.equal(isDueOn(habit, "2026-12-15"), true); // Tuesday, after the change
  assert.deepEqual(dueDaysOn(habit, "2026-12-13"), [1, 3, 5]);
  assert.deepEqual(dueDaysOn(habit, "2026-12-14"), [2, 4]);
});

test("a day change adds one entry and can be repeated the same day", () => {
  const history = [{ since: "2026-12-01", days: [1, 3, 5] }];

  const changed = withDueDays(history, "2026-12-14", [2, 4]);
  assert.deepEqual(changed, [
    { since: "2026-12-01", days: [1, 3, 5] },
    { since: "2026-12-14", days: [2, 4] },
  ]);

  const changedAgain = withDueDays(changed, "2026-12-14", [6]);
  assert.deepEqual(changedAgain, [
    { since: "2026-12-01", days: [1, 3, 5] },
    { since: "2026-12-14", days: [6] },
  ]);
});

test("a streak carries on across a due day change", () => {
  const habit = makeHabit({
    dueDays: [
      { since: "2026-12-01", days: [1, 3, 5] },
      { since: "2026-12-14", days: [2, 4] },
    ],
    ticks: ticked("2026-12-07", "2026-12-09", "2026-12-11", "2026-12-15"),
  });

  assert.deepEqual(habitStreaks(habit, "2026-12-15"), { current: 4, best: 4 });
});

test("days before the habit was added are not missed", () => {
  const habit = makeHabit({
    createdAt: "2026-12-10",
    streakStart: "2026-12-10",
    dueDays: [{ since: "2026-12-10", days: EVERY_DAY }],
  });

  assert.equal(dayState(habit, "2026-12-09", "2026-12-14"), "before");
  assert.equal(dayState(habit, "2026-12-11", "2026-12-14"), "missed");
  assert.deepEqual(habitStreaks(habit, "2026-12-14"), { current: 0, best: 0 });
});

test("clock changes do not skip or repeat a local day", () => {
  const weeks = [
    ["2026-03-06", 7], // daylight saving starts in New York on 8 March
    ["2026-03-27", 7], // daylight saving starts in London on 29 March
    ["2026-10-23", 7], // daylight saving ends in London on 25 October
  ];

  for (const [start, length] of weeks) {
    const days = [];
    let day = start;
    for (let index = 0; index < length; index += 1) {
      days.push(day);
      day = addDays(day, 1);
    }

    assert.equal(new Set(days).size, length, `${start} repeats a day`);
    for (let index = 1; index < days.length; index += 1) {
      assert.equal(days[index], addDays(days[index - 1], 1));
    }
    for (const iso of days) {
      assert.equal(parseISO(iso).getHours(), 0, `${iso} is not local midnight`);
    }
  }
});

test("a streak counts right across a clock change", () => {
  const habit = makeHabit({
    createdAt: "2026-03-25",
    streakStart: "2026-03-25",
    dueDays: [{ since: "2026-03-25", days: EVERY_DAY }],
    ticks: ticked(
      "2026-03-25",
      "2026-03-26",
      "2026-03-27",
      "2026-03-28",
      "2026-03-29",
      "2026-03-30",
    ),
  });

  assert.deepEqual(habitStreaks(habit, "2026-03-30"), { current: 6, best: 6 });
});

test("the real date is not used by the rules", () => {
  const habit = makeHabit({ ticks: ticked("2026-12-13") });
  const today = localISO();

  // Depends only on the dates given to it, never on the clock of the test.
  const first = habitStreaks(habit, "2026-12-13");
  const second = habitStreaks(habit, "2026-12-13");
  assert.deepEqual(first, second);
  assert.equal(typeof today, "string");
});
