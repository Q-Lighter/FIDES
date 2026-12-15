/**
 * Reflexio rules: moods, weekly notes and the month calendar.
 *
 * Pure functions only, so they can be tested with Node.
 * A local date is written as "YYYY-MM-DD". A week is keyed by its Monday.
 */

import { isISODate, localISO, parseISO, startOfWeek, weekdayIndex } from "./dates.js";

/** The eight moods, with the exact names and gradients from SPEC.md. */
export const MOODS = [
  { id: "great", name: "Great", from: "#D8451A", to: "#931827" },
  { id: "good", name: "Good", from: "#F98A35", to: "#D2520F" },
  { id: "alright", name: "Alright", from: "#FCC06E", to: "#E8862B" },
  { id: "fine", name: "Fine", from: "#9A9A9E", to: "#66666C" },
  { id: "anxious", name: "Anxious", from: "#1B8C9C", to: "#0C5878" },
  { id: "stressed", name: "Stressed", from: "#0E628A", to: "#08396A" },
  { id: "lost", name: "Lost", from: "#0A3A66", to: "#041D42" },
  { id: "numb", name: "Numb", from: "#061B36", to: "#01060E" },
];

export const MOOD_BY_ID = Object.fromEntries(MOODS.map((mood) => [mood.id, mood]));

export function isMoodId(value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(MOOD_BY_ID, value);
}

/* ---------- Moods ---------- */

/** A mood can be set for today only. Past days are locked. */
export function canSetMood(iso, today) {
  return isISODate(iso) && isISODate(today) && iso === today;
}

/**
 * Sets one mood for today. One mood per local date: a new choice replaces
 * today's mood. Returns the saved moods unchanged when the change is refused.
 */
export function setMood(moods, iso, moodId, today) {
  const base = moods && typeof moods === "object" ? moods : {};
  if (!canSetMood(iso, today) || !isMoodId(moodId)) return base;
  return { ...base, [iso]: moodId };
}

/* ---------- Weekly notes ---------- */

/**
 * A note is for one Monday to Sunday week, keyed by its Monday.
 * It can be written on that week's Sunday only and locks at midnight.
 */
export function canWriteNote(weekKey, today) {
  return (
    isISODate(weekKey) &&
    isISODate(today) &&
    weekdayIndex(today) === 7 &&
    startOfWeek(weekKey) === weekKey &&
    weekKey === startOfWeek(today)
  );
}

/** Saves a note for this week on Sunday. Empty text removes the note. */
export function saveNote(reflections, weekKey, text, today) {
  const base = reflections && typeof reflections === "object" ? reflections : {};
  if (!canWriteNote(weekKey, today)) return base;

  const next = { ...base };
  const value = typeof text === "string" ? text : "";
  if (value.trim() === "") delete next[weekKey];
  else next[weekKey] = value;
  return next;
}

/* ---------- Month calendar ---------- */

/** @returns {{year: number, month: number}} Month from 1 to 12. */
export function monthOf(iso) {
  const date = parseISO(iso);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

export function addMonths(view, delta) {
  const total = view.year * 12 + (view.month - 1) + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 };
}

export function compareMonths(a, b) {
  return a.year - b.year || a.month - b.month;
}

export function isCurrentMonth(view, today) {
  return compareMonths(view, monthOf(today)) === 0;
}

/**
 * Moves the shown month. Future months are blocked. When the app start date
 * is given, months before the start month are blocked too.
 */
export function shiftMonth(view, delta, today, startedOn = null) {
  const next = addMonths(view, delta);
  if (compareMonths(next, monthOf(today)) > 0) return view;
  if (startedOn && compareMonths(next, monthOf(startedOn)) < 0) return view;
  return next;
}

/** Days before the app started and future days stay blank in the calendar. */
export function canShowDay(iso, today, startedOn) {
  return isISODate(iso) && iso <= today && (!startedOn || iso >= startedOn);
}

/**
 * The days of a month, Monday first. `null` cells are blank spaces before
 * the first day and after the last day.
 */
export function monthGrid(year, month) {
  const first = localISO(new Date(year, month - 1, 1));
  const lastDay = new Date(year, month, 0).getDate();
  const lead = weekdayIndex(first) - 1;
  const cells = Array(lead).fill(null);
  for (let day = 1; day <= lastDay; day += 1) {
    cells.push(localISO(new Date(year, month - 1, day)));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });

/** Example: "December 2026". */
export function monthLabel(view) {
  return monthFormat.format(new Date(view.year, view.month - 1, 1));
}
