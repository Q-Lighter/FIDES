/**
 * Habit rules: due days, pauses, day states, streaks, archive and restore.
 *
 * These are pure functions over a habit object and local dates
 * ("YYYY-MM-DD"). No DOM, no storage, so the rules can be tested on their own.
 *
 * A habit looks like:
 * {
 *   id, name,
 *   createdAt,                     // the day it was added
 *   dueDays: [{ since, days }],    // weekday history, oldest first
 *   ticks: { "YYYY-MM-DD": true },
 *   pauses: [{ start, end|null }], // end null = still paused
 *   streakStart,                   // the day streaks count from (reset on restore)
 *   bestFloor                     // best streak kept from before an archive
 * }
 */

import { addDays, weekdayIndex } from "./dates.js";

export const MAX_HABITS = 10;

/** The due weekdays on a date: the last change on or before it. */
export function dueDaysOn(habit, iso) {
  const history = Array.isArray(habit.dueDays) ? habit.dueDays : [];
  let days = [];
  for (const entry of history) {
    if (entry.since <= iso) days = entry.days;
  }
  return days;
}

/** True when the habit is due on a date. */
export function isDueOn(habit, iso) {
  return dueDaysOn(habit, iso).includes(weekdayIndex(iso));
}

/** True when a date falls inside a pause. */
export function isPausedOn(habit, iso) {
  const pauses = Array.isArray(habit.pauses) ? habit.pauses : [];
  return pauses.some(
    (pause) => pause.start <= iso && (pause.end === null || iso <= pause.end),
  );
}

/** The day streaks count from. A restored habit starts its streak again. */
export function streakStartOf(habit) {
  const created = habit.createdAt || "";
  const start = habit.streakStart || created;
  return start > created ? start : created;
}

/**
 * Current and best streak, counting due days only.
 *
 * - Days that are not due are skipped.
 * - Paused days are skipped.
 * - A ticked due day adds one.
 * - An unticked due day only breaks the run once it is too late to tick it.
 *   Today and yesterday can still be ticked, so they never break it.
 */
export function habitStreaks(habit, today) {
  const start = streakStartOf(habit);
  let best = Math.max(0, Number(habit.bestFloor) || 0);
  let run = 0;

  if (!start || start > today) return { current: 0, best };

  const openFrom = addDays(today, -1);
  for (let day = start; day <= today; day = addDays(day, 1)) {
    if (isPausedOn(habit, day)) continue;
    if (!isDueOn(habit, day)) continue;

    if (habit.ticks && habit.ticks[day]) {
      run += 1;
      if (run > best) best = run;
    } else if (day < openFrom) {
      run = 0;
    }
  }

  return { current: run, best };
}

/** True when a day can be ticked or unticked: due, today or yesterday, not paused. */
export function canTickDay(habit, iso, today) {
  if (iso !== today && iso !== addDays(today, -1)) return false;
  if (habit.createdAt && iso < habit.createdAt) return false;
  if (isPausedOn(habit, iso)) return false;
  return isDueOn(habit, iso);
}

/**
 * The look and meaning of one day.
 * "before"   the habit did not exist yet
 * "paused"   paused
 * "notdue"   not a due day
 * "future"   due, but later this week
 * "ticked"   done
 * "open"     due, today or yesterday, not done
 * "missed"   due, not done, too late to tick
 */
export function dayState(habit, iso, today) {
  const yesterday = addDays(today, -1);
  if (habit.createdAt && iso < habit.createdAt) return "before";
  if (isPausedOn(habit, iso)) return "paused";
  if (iso > today) return isDueOn(habit, iso) ? "future" : "notdue";
  if (habit.ticks && habit.ticks[iso]) return "ticked";
  if (!isDueOn(habit, iso)) return "notdue";
  if (iso === today || iso === yesterday) return "open";
  return "missed";
}

/** Adds a day change to the due-day history. Older days keep their weekdays. */
export function withDueDays(history, since, days) {
  return [...history.filter((entry) => entry.since < since), { since, days }];
}

/** Starts a pause on a date. */
export function withPause(habit, today) {
  if (isPausedOn(habit, today)) return habit;
  return { ...habit, pauses: [...(habit.pauses || []), { start: today, end: null }] };
}

/** Ends a pause so that the first active day is today. */
export function withoutPause(habit, today) {
  const yesterday = addDays(today, -1);
  const pauses = (habit.pauses || [])
    .map((pause) =>
      pause.end === null ? { ...pause, end: pause.start <= yesterday ? yesterday : null } : pause,
    )
    .filter((pause) => pause.end !== null);
  return { ...habit, pauses };
}

/** Makes an archive entry, with the streaks it had on the day it was removed. */
export function archiveEntry(habit, today) {
  const { current, best } = habitStreaks(habit, today);
  return {
    ...habit,
    removedAt: today,
    currentStreak: current,
    bestStreak: best,
  };
}

/**
 * Brings an archived habit back.
 *
 * The current streak starts again at 0, the best streak is kept, and every
 * day it was archived becomes a pause, so that time is not missed.
 */
export function restoreEntry(entry, today) {
  const yesterday = addDays(today, -1);
  const removedAt = entry.removedAt || today;
  const closed = (entry.pauses || []).filter((pause) => pause.end !== null);
  const gap = removedAt <= yesterday ? [{ start: removedAt, end: yesterday }] : [];
  const bestFloor = Math.max(
    0,
    Number(entry.bestStreak) || 0,
    Number(entry.bestFloor) || 0,
  );

  return {
    id: entry.id,
    name: entry.name,
    createdAt: entry.createdAt,
    dueDays: Array.isArray(entry.dueDays) ? entry.dueDays : [],
    ticks: entry.ticks || {},
    pauses: [...closed, ...gap],
    streakStart: today,
    bestFloor,
  };
}
