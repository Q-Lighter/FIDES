/**
 * Tests for the stats rules: weeks, pauses, mid-week habits, changed due days,
 * weeks with nothing due, four-week trends and clock changes.
 * Run with: npm test   (or TZ=Europe/London node --test tests/*.test.js)
 */

import test from "node:test";
import assert from "node:assert/strict";

import { addDays, parseISO } from "../js/dates.js";
import { habitStreaks } from "../js/habits.js";
import {
  countsOn,
  habitFourWeeks,
  habitFourWeekText,
  habitSummaries,
  percentOf,
  recentWeeks,
  weekDoneText,
  weekPercentText,
  weekStats,
  weekSummary,
  weekTrendText,
} from "../js/stats.js";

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

test("this week counts habit days due up to today, not the full week", () => {
  const today = "2026-12-15"; // Tuesday
  const habit = makeHabit({ ticks: ticked("2026-12-14", "2026-12-10") });

  const stats = weekStats([habit], "2026-12-14", today);
  assert.deepEqual(stats, {
    weekStart: "2026-12-14",
    done: 1,
    due: 2, // Monday 14 and today Tuesday 15 only
    percent: 50,
  });
  assert.equal(weekDoneText(stats), "1 of 2 done");
  assert.equal(weekPercentText(stats), "50%");
  assert.equal(weekSummary(stats), "1 of 2, 50%");

  // No ticks yet is 0%, not "Nothing due".
  const none = weekStats([makeHabit()], "2026-12-14", today);
  assert.equal(none.percent, 0);
  assert.equal(weekSummary(none), "0 of 2, 0%");
});

test("a past week counts all seven days and does not change with today", () => {
  const today = "2026-12-15";
  const habit = makeHabit({
    ticks: ticked(
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ),
  });

  const stats = weekStats([habit], "2026-12-07", today);
  assert.deepEqual(stats, {
    weekStart: "2026-12-07",
    done: 5,
    due: 7,
    percent: 71,
  });
  assert.equal(weekSummary(stats), "5 of 7, 71%");
  assert.equal(weekTrendText(stats), "Week of 7 Dec: 71%");
});

test("paused days count as neither due nor done", () => {
  const today = "2026-12-15";
  const habit = makeHabit({
    pauses: [{ start: "2026-12-08", end: "2026-12-15" }],
    // Ticks inside a pause cannot happen, and are ignored if present.
    ticks: ticked("2026-12-07", "2026-12-08", "2026-12-10"),
  });

  const lastWeek = weekStats([habit], "2026-12-07", today);
  assert.deepEqual(lastWeek, {
    weekStart: "2026-12-07",
    done: 1,
    due: 1, // only Monday 7 is active
    percent: 100,
  });

  const thisWeek = weekStats([habit], "2026-12-14", today);
  assert.equal(thisWeek.due, 0);
  assert.equal(thisWeek.done, 0);
  assert.equal(thisWeek.percent, null);
  assert.equal(weekDoneText(thisWeek), "Nothing due");
  assert.equal(weekSummary(thisWeek), "Nothing due");
});

test("habits added mid-week count only from the day they were added", () => {
  const today = "2026-12-15";
  const habit = makeHabit({
    createdAt: "2026-12-10", // Thursday
    streakStart: "2026-12-10",
    dueDays: [{ since: "2026-12-10", days: EVERY_DAY }],
    ticks: ticked("2026-12-10", "2026-12-11"),
  });

  const lastWeek = weekStats([habit], "2026-12-07", today);
  assert.deepEqual(lastWeek, {
    weekStart: "2026-12-07",
    done: 2,
    due: 4, // Thursday 10 to Sunday 13
    percent: 50,
  });

  const before = weekStats([habit], "2026-11-30", today);
  assert.equal(before.due, 0);
  assert.equal(weekSummary(before), "Nothing due");

  // Four weeks: Dec 10 to today Dec 15 = 6 due days, 2 done.
  const four = habitFourWeeks(habit, today);
  assert.equal(four.done, 2);
  assert.equal(four.due, 6);
  assert.equal(four.percent, 33);
});

test("changed due days use the due-day history and keep old weeks as they were", () => {
  const today = "2026-12-15";
  const habit = makeHabit({
    dueDays: [
      { since: "2026-12-01", days: [1, 3, 5] }, // Mon, Wed, Fri
      { since: "2026-12-09", days: [2, 4, 6] }, // Tue, Thu, Sat from 9 Dec
    ],
    ticks: ticked("2026-12-07", "2026-12-10"),
  });

  // Week 7–13 Dec: Mon 7 (old), Thu 10 (new), Sat 12 (new). Wed 9 and Fri 11 are not due.
  const changedWeek = weekStats([habit], "2026-12-07", today);
  assert.deepEqual(changedWeek, {
    weekStart: "2026-12-07",
    done: 2,
    due: 3,
    percent: 67,
  });

  // Week 30 Nov–6 Dec still uses the old Mon, Wed, Fri. Monday 30 Nov is
  // before the habit was added, so Wed 2 and Fri 4 are the due days.
  const oldWeek = weekStats([habit], "2026-11-30", today);
  assert.deepEqual(oldWeek, {
    weekStart: "2026-11-30",
    done: 0,
    due: 2,
    percent: 0,
  });

  // The change day itself uses the new days only: Wed 9 Dec is not due.
  assert.equal(countsOn(habit, "2026-12-08", today).due, false); // Tuesday before the change
  assert.equal(countsOn(habit, "2026-12-09", today).due, false); // Wednesday on the change day
  assert.equal(countsOn(habit, "2026-12-10", today).due, true); // Thursday after the change
});

test("weeks with nothing due say Nothing due, not 0%", () => {
  const today = "2026-12-15";

  const empty = weekStats([], "2026-12-07", today);
  assert.deepEqual(empty, { weekStart: "2026-12-07", done: 0, due: 0, percent: null });
  assert.equal(percentOf(0, 0), null);
  assert.equal(weekDoneText(empty), "Nothing due");
  assert.equal(weekPercentText(empty), "Nothing due");
  assert.equal(weekSummary(empty), "Nothing due");
  assert.equal(weekTrendText(empty), "Week of 7 Dec: Nothing due");

  // A habit paused for all four weeks has nothing due either.
  const paused = makeHabit({
    pauses: [{ start: "2026-11-01", end: null }],
  });
  const four = habitFourWeeks(paused, today);
  assert.equal(four.due, 0);
  assert.equal(four.percent, null);
  assert.equal(four.paused, true);
  assert.equal(habitFourWeekText(four), "Nothing due in the last four weeks");

  // A habit with due days and no ticks is 0%, not "Nothing due".
  const active = habitFourWeeks(makeHabit({ ticks: {} }), today);
  assert.equal(active.percent, 0);
  assert.equal(habitFourWeekText(active).includes("(0%)"), true);
});

test("the trend lists this week and the three before, oldest first", () => {
  const today = "2026-12-15";

  const weeks = recentWeeks([], today);
  assert.deepEqual(
    weeks.map((week) => week.weekStart),
    ["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"],
  );
  assert.deepEqual(
    weeks.map((week) => week.current),
    [false, false, false, true],
  );
  assert.equal(weekTrendText(weeks[0]), "Week of 23 Nov: Nothing due");

  // Percentages follow each week's own ticks.
  const habit = makeHabit({
    createdAt: "2026-11-23",
    streakStart: "2026-11-23",
    dueDays: [{ since: "2026-11-23", days: EVERY_DAY }],
    ticks: ticked(
      // Week of 23 Nov: 7 of 7
      "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29",
      // Week of 30 Nov: 1 of 7
      "2026-11-30",
      // Week of 7 Dec: 0 of 7
      // Week of 14 Dec: 1 of 2 up to Tuesday
      "2026-12-14",
    ),
  });
  const trend = recentWeeks([habit], today);
  assert.deepEqual(
    trend.map((week) => week.percent),
    [100, 14, 0, 50],
  );
  assert.equal(weekTrendText(trend[0]), "Week of 23 Nov: 100%");
  assert.equal(weekTrendText(trend[2]), "Week of 7 Dec: 0%");
  assert.equal(weekTrendText(trend[3]), "Week of 14 Dec: 50%");
});

test("each habit gets four-week totals, paused state and its streaks", () => {
  const today = "2026-12-15";
  const habit = makeHabit({
    ticks: ticked(
      "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
      "2026-12-14",
      // Older than four weeks: does not count.
      "2026-11-20",
    ),
  });

  const summary = habitSummaries([habit], today)[0];
  assert.equal(summary.name, "Read");
  assert.equal(summary.due, 15); // Dec 1 to Dec 15
  assert.equal(summary.done, 7);
  assert.equal(summary.percent, 47);
  assert.equal(summary.paused, false);
  assert.deepEqual(
    { current: summary.currentStreak, best: summary.bestStreak },
    habitStreaks(habit, today),
  );
  assert.equal(summary.currentStreak, 1);
  assert.equal(summary.bestStreak, 6);
  assert.equal(
    habitFourWeekText(summary),
    "7 of 15 due days done in the last four weeks (47%)",
  );

  const paused = habitSummaries(
    [makeHabit({ id: "h2", name: "Walk", pauses: [{ start: today, end: null }] })],
    today,
  )[0];
  assert.equal(paused.paused, true);
  assert.equal(paused.name, "Walk");
});

test("week totals are right across daylight saving clock changes", () => {
  const weeks = [
    "2026-03-02", // New York clock change on 8 March
    "2026-03-23", // London clock change on 29 March
    "2026-10-19", // London clock change on 25 October
  ];

  for (const start of weeks) {
    const days = [];
    for (let index = 0; index < 7; index += 1) {
      const iso = addDays(start, index);
      days.push(iso);
      assert.equal(parseISO(iso).getHours(), 0, `${iso} is not local midnight`);
    }
    assert.equal(new Set(days).size, 7, `${start} repeats a day`);

    const habit = makeHabit({
      createdAt: "2026-01-01",
      streakStart: "2026-01-01",
      dueDays: [{ since: "2026-01-01", days: EVERY_DAY }],
      ticks: ticked(...days),
    });

    const stats = weekStats([habit], start, days[6]);
    assert.deepEqual(
      stats,
      { weekStart: start, done: 7, due: 7, percent: 100 },
      start,
    );
  }
});
