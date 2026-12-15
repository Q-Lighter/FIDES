/**
 * Tests for the Reflexio rules: moods, weekly notes and month navigation.
 * Run with: npm test   (or TZ=Europe/London node --test tests/*.test.js)
 */

import test from "node:test";
import assert from "node:assert/strict";

import { weekdayIndex } from "../js/dates.js";
import {
  MOODS,
  addMonths,
  canSetMood,
  canShowDay,
  canWriteNote,
  compareMonths,
  isCurrentMonth,
  isMoodId,
  monthGrid,
  monthLabel,
  monthOf,
  saveNote,
  setMood,
  shiftMonth,
} from "../js/reflexio.js";
import { DATA_VERSION, storage } from "../js/storage.js";

test("the eight moods have the exact names and gradients from the spec", () => {
  assert.deepEqual(
    MOODS.map((mood) => mood.name),
    ["Great", "Good", "Alright", "Fine", "Anxious", "Stressed", "Lost", "Numb"],
  );
  assert.deepEqual(
    MOODS.map((mood) => [mood.from, mood.to]),
    [
      ["#D8451A", "#931827"],
      ["#F98A35", "#D2520F"],
      ["#FCC06E", "#E8862B"],
      ["#9A9A9E", "#66666C"],
      ["#1B8C9C", "#0C5878"],
      ["#0E628A", "#08396A"],
      ["#0A3A66", "#041D42"],
      ["#061B36", "#01060E"],
    ],
  );
});

test("one mood per day: a new choice replaces today's mood", () => {
  const day = "2026-12-15";
  let moods = {};
  moods = setMood(moods, day, "great", day);
  moods = setMood(moods, day, "good", day);

  assert.deepEqual(moods, { "2026-12-15": "good" });
  assert.equal(Object.keys(moods).length, 1);
  assert.equal(isMoodId("good"), true);
  assert.equal(isMoodId("happy"), false);
});

test("past days and future days cannot be given a mood", () => {
  const today = "2026-12-15";
  const yesterday = "2026-12-14";

  assert.equal(canSetMood(today, today), true);
  assert.equal(canSetMood(yesterday, today), false);
  assert.equal(canSetMood("2026-12-16", today), false);

  const moods = { "2026-12-14": "fine" };
  assert.deepEqual(setMood(moods, yesterday, "great", today), moods);
});

test("a mood locks at midnight", () => {
  const sunday = "2026-12-13";
  const monday = "2026-12-14";

  const moods = setMood({}, sunday, "alright", sunday);
  assert.equal(moods[sunday], "alright");

  // After midnight it is Monday. Sunday can never change again.
  assert.equal(canSetMood(sunday, monday), false);
  assert.deepEqual(setMood(moods, sunday, "numb", monday), moods);
});

test("an unknown mood is refused", () => {
  const today = "2026-12-15";
  assert.deepEqual(setMood({}, today, "sleepy", today), {});
});

test("a weekly note can be written on Sunday only", () => {
  const week = "2026-12-14"; // Monday
  const sunday = "2026-12-20";

  for (const day of [
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
  ]) {
    assert.equal(canWriteNote(week, day), false, day);
  }

  assert.equal(canWriteNote(week, sunday), true);
  assert.equal(canWriteNote("2026-12-13", sunday), false); // last week's Monday
  assert.equal(canWriteNote("2026-12-15", sunday), false); // not a Monday
  assert.equal(canWriteNote("2026-12-21", sunday), false); // next week
});

test("a weekly note locks at midnight and other weeks stay untouched", () => {
  const oldWeek = "2026-12-07";
  const week = "2026-12-14";
  const sunday = "2026-12-20";
  const monday = "2026-12-21";

  const notes = { [oldWeek]: "Old note" };
  const saved = saveNote(notes, week, "This week", sunday);
  assert.deepEqual(saved, { "2026-12-07": "Old note", "2026-12-14": "This week" });

  // At midnight it is Monday: the note cannot change.
  assert.deepEqual(saveNote(saved, week, "Changed", monday), saved);
  assert.equal(saved[week], "This week");

  // Clear text removes the note.
  assert.deepEqual(saveNote(saved, week, "   ", sunday), { "2026-12-07": "Old note" });
});

test("month navigation goes back and never into the future", () => {
  const today = "2026-12-15";
  const started = "2026-11-20";

  const dec = monthOf(today);
  assert.deepEqual(dec, { year: 2026, month: 12 });
  assert.equal(monthLabel(dec), "December 2026");
  assert.equal(isCurrentMonth(dec, today), true);

  const nov = shiftMonth(dec, -1, today, started);
  assert.deepEqual(nov, { year: 2026, month: 11 });
  assert.equal(isCurrentMonth(nov, today), false);
  assert.equal(compareMonths(nov, dec) < 0, true);

  // No later than this month.
  assert.deepEqual(shiftMonth(dec, 1, today, started), dec);
  assert.deepEqual(shiftMonth(nov, 1, today, started), dec);

  // No earlier than the month the app started.
  assert.deepEqual(shiftMonth(nov, -1, today, started), nov);

  // Across the year boundary.
  assert.deepEqual(addMonths(monthOf("2026-01-10"), -1), { year: 2025, month: 12 });
});

test("the month grid starts on Monday", () => {
  const grid = monthGrid(2026, 12);
  assert.equal(grid.length % 7, 0);

  const firstReal = grid.findIndex((cell) => cell !== null);
  assert.equal(firstReal, weekdayIndex("2026-12-01") - 1);
  assert.equal(grid[firstReal], "2026-12-01");
  assert.equal(grid.filter((cell) => cell !== null).length, 31);
  assert.equal(grid.includes("2026-12-31"), true);
  assert.equal(grid[grid.length - 1], null); // December ends before Sunday
});

test("days before the app started and future days stay blank", () => {
  const today = "2026-12-15";
  const started = "2026-12-10";

  assert.equal(canShowDay("2026-12-09", today, started), false);
  assert.equal(canShowDay("2026-12-10", today, started), true);
  assert.equal(canShowDay(today, today, started), true);
  assert.equal(canShowDay("2026-12-16", today, started), false);
});

test("storage is version 5 and saves moods and notes through the module", () => {
  assert.equal(DATA_VERSION, 5);

  const state = storage.state();
  assert.equal(state.version, 5);
  assert.deepEqual(state.moods, {});
  assert.deepEqual(state.reflections, {});

  storage.set(
    "moods",
    setMood(storage.get("moods", {}), "2026-12-15", "good", "2026-12-15"),
  );
  storage.set(
    "reflections",
    saveNote(storage.get("reflections", {}), "2026-12-14", "A note", "2026-12-20"),
  );

  assert.equal(storage.get("moods")["2026-12-15"], "good");
  assert.equal(storage.get("reflections")["2026-12-14"], "A note");
});
