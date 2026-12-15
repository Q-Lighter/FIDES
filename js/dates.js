/**
 * Local date helpers.
 *
 * A "local date" is the day on this phone, written as "YYYY-MM-DD". All app
 * data uses this form. Local dates compare correctly as plain strings.
 */

export const WEEKDAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const pad = (value) => String(value).padStart(2, "0");

/** @returns {string} The local date of a Date object, or of today. */
export function localISO(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** @returns {Date} Local midnight of a "YYYY-MM-DD" date. */
export function parseISO(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** Moves a date by a number of days. Safe across daylight saving changes. */
export function addDays(iso, days) {
  const date = parseISO(iso);
  date.setDate(date.getDate() + days);
  return localISO(date);
}

/** @returns {number} 1 = Monday ... 7 = Sunday. */
export function weekdayIndex(iso) {
  const day = parseISO(iso).getDay();
  return day === 0 ? 7 : day;
}

/** @returns {string} The Monday of the week that holds this date. */
export function startOfWeek(iso) {
  return addDays(iso, -(weekdayIndex(iso) - 1));
}

const longFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const shortFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** Example: "Monday 14 December". */
export function formatLong(iso) {
  return longFormat.format(parseISO(iso));
}

/** Example: "Mon 14 Dec". */
export function formatShort(iso) {
  return shortFormat.format(parseISO(iso));
}

const dayMonthFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });

/** Example: "7 Dec". */
export function formatDayMonth(iso) {
  return dayMonthFormat.format(parseISO(iso));
}

const mediumFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** Example: "7 Dec 2026". */
export function formatMedium(iso) {
  return mediumFormat.format(parseISO(iso));
}

/** @returns {number} The day of the month, 1 to 31. */
export function dayNumber(iso) {
  return Number(iso.slice(8, 10));
}

const monthLong = new Intl.DateTimeFormat("en-GB", { month: "long" });
const monthShort = new Intl.DateTimeFormat("en-GB", { month: "short" });

/**
 * The Monday to Sunday week as text.
 * Example: "14–20 December" or "29 Dec – 4 Jan".
 */
export function formatWeekRange(startISO) {
  const endISO = addDays(startISO, 6);
  const start = parseISO(startISO);
  const end = parseISO(endISO);

  if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
    return `${start.getDate()}–${end.getDate()} ${monthLong.format(end)}`;
  }
  return `${start.getDate()} ${monthShort.format(start)} – ${end.getDate()} ${monthShort.format(end)}`;
}

/** @returns {boolean} True for a well-formed "YYYY-MM-DD" date. */
export function isISODate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
