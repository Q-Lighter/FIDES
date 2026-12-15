/**
 * Stats rules: weeks, trends and four-week habit totals.
 *
 * These are pure functions over habits and local dates ("YYYY-MM-DD").
 * Nothing is saved for stats: every figure is worked out from the saved ticks,
 * due days, pauses and dates.
 *
 * Counting rules:
 * - Only days up to today count. This week stops at today; past weeks end on
 *   their Sunday.
 * - Days before a habit was added do not count.
 * - Paused days do not count, for or against.
 * - Due weekdays come from the habit's due-day history, so a change applies
 *   from the day it was made and never rewrites older days.
 */

import { addDays, formatDayMonth, startOfWeek } from "./dates.js";
import { habitStreaks, isDueOn, isPausedOn } from "./habits.js";

export const TREND_WEEKS = 4;

/**
 * Did a habit count on one date?
 * @returns {{due: boolean, done: boolean}}
 */
export function countsOn(habit, iso, today) {
  if (iso > today) return { due: false, done: false };
  if (habit.createdAt && iso < habit.createdAt) return { due: false, done: false };
  if (isPausedOn(habit, iso)) return { due: false, done: false };
  if (!isDueOn(habit, iso)) return { due: false, done: false };
  return { due: true, done: Boolean(habit.ticks && habit.ticks[iso]) };
}

/** Rounded whole percent, or null when nothing was due. */
export function percentOf(done, due) {
  return due > 0 ? Math.round((done * 100) / due) : null;
}

/**
 * One Monday to Sunday week for a list of current habits.
 * The current week stops at today.
 * @returns {{weekStart: string, done: number, due: number, percent: number|null}}
 */
export function weekStats(habits, weekStart, today) {
  const list = Array.isArray(habits) ? habits : [];
  const sunday = addDays(weekStart, 6);
  const end = sunday > today ? today : sunday;

  let done = 0;
  let due = 0;
  for (let iso = weekStart; iso <= end; iso = addDays(iso, 1)) {
    for (const habit of list) {
      const counts = countsOn(habit, iso, today);
      if (!counts.due) continue;
      due += 1;
      if (counts.done) done += 1;
    }
  }

  return { weekStart, done, due, percent: percentOf(done, due) };
}

/** Example: "4 of 10 done", or "Nothing due". */
export function weekDoneText(stats) {
  return stats.due === 0 ? "Nothing due" : `${stats.done} of ${stats.due} done`;
}

/** Example: "40%", or "Nothing due". */
export function weekPercentText(stats) {
  return stats.percent === null ? "Nothing due" : `${stats.percent}%`;
}

/** Weekly line for notes: "4 of 10, 40%", or "Nothing due". */
export function weekSummary(stats) {
  return stats.due === 0 ? "Nothing due" : `${stats.done} of ${stats.due}, ${stats.percent}%`;
}

/** Text version of a trend bar: "Week of 7 Dec: 78%". */
export function weekTrendText(stats) {
  const value = stats.percent === null ? "Nothing due" : `${stats.percent}%`;
  return `Week of ${formatDayMonth(stats.weekStart)}: ${value}`;
}

/**
 * The last weeks, oldest first, ending with the current week.
 * Each entry has `current: true` for the week that holds today.
 */
export function recentWeeks(habits, today, count = TREND_WEEKS) {
  const currentStart = startOfWeek(today);
  const weeks = [];
  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const weekStart = addDays(currentStart, offset * 7);
    weeks.push({ ...weekStats(habits, weekStart, today), current: offset === 0 });
  }
  return weeks;
}

/**
 * One habit over the last `count` weeks, up to today.
 * @returns {{done: number, due: number, percent: number|null, paused: boolean, currentStreak: number, bestStreak: number}}
 */
export function habitFourWeeks(habit, today, count = TREND_WEEKS) {
  const currentStart = startOfWeek(today);
  let done = 0;
  let due = 0;
  for (let offset = -(count - 1); offset <= 0; offset += 1) {
    const weekStart = addDays(currentStart, offset * 7);
    const stats = weekStats([habit], weekStart, today);
    done += stats.done;
    due += stats.due;
  }

  const streaks = habitStreaks(habit, today);
  return {
    done,
    due,
    percent: percentOf(done, due),
    paused: isPausedOn(habit, today),
    currentStreak: streaks.current,
    bestStreak: streaks.best,
  };
}

/** Example: "12 of 20 due days done in the last four weeks (60%)". */
export function habitFourWeekText(summary) {
  if (summary.due === 0) return "Nothing due in the last four weeks";
  return `${summary.done} of ${summary.due} due days done in the last four weeks (${summary.percent}%)`;
}

/** Four-week totals for every current habit, in the saved order. */
export function habitSummaries(habits, today, count = TREND_WEEKS) {
  return (Array.isArray(habits) ? habits : []).map((habit) => ({
    id: habit.id,
    name: habit.name,
    ...habitFourWeeks(habit, today, count),
  }));
}
