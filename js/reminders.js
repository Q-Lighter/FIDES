/**
 * Reminder rules. Pure functions only, so they can be tested with Node.
 *
 * Two daily reminders: morning and evening. Each has its own on/off and time.
 * Both use the exact text "Time to check in". The evening reminder is sent
 * even if every habit and to-do is done; nothing here checks the day's work.
 */

export const REMINDER_TEXT = "Time to check in";

/** Stable notification ids so a change can replace the right reminders. */
export const REMINDER_IDS = Object.freeze({ morning: 1001, evening: 1002 });

export const REMINDER_KEYS = Object.freeze(["morning", "evening"]);

/** Defaults: both off, so notification permission is asked when first turned on. */
export const DEFAULT_REMINDERS = Object.freeze({
  morning: Object.freeze({ enabled: false, time: "08:00" }),
  evening: Object.freeze({ enabled: false, time: "21:00" }),
});

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** True for a 24-hour time string such as "08:00" or "21:00". */
export function isValidTime(value) {
  return typeof value === "string" && TIME_PATTERN.test(value);
}

/** Returns a fresh, valid reminders object from saved or missing data. */
export function normalizeReminders(raw) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const key of REMINDER_KEYS) {
    const entry =
      source[key] && typeof source[key] === "object" && !Array.isArray(source[key]) ? source[key] : {};
    out[key] = {
      enabled: entry.enabled === true,
      time: isValidTime(entry.time) ? entry.time : DEFAULT_REMINDERS[key].time,
    };
  }
  return out;
}

/** "08:00" -> { hour: 8, minute: 0 }, or null when invalid. */
export function parseTime(value) {
  if (!isValidTime(value)) return null;
  const match = TIME_PATTERN.exec(value);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** Returns a fresh copy of the reminders from a storage settings object. */
export function remindersFromSettings(settings) {
  const value = settings && typeof settings === "object" ? settings.reminders : null;
  return normalizeReminders(value);
}

/**
 * The next reminder after `now` (local time), or null when both are off.
 * @returns {{key: "morning"|"evening", time: string, at: Date, today: boolean}|null}
 */
export function nextReminder(settings, now = new Date()) {
  const reminders = remindersFromSettings(settings);
  const candidates = [];

  for (const key of REMINDER_KEYS) {
    const entry = reminders[key];
    if (!entry.enabled) continue;
    const parsed = parseTime(entry.time);
    if (!parsed) continue;

    const at = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      parsed.hour,
      parsed.minute,
      0,
      0,
    );
    if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);

    candidates.push({
      key,
      time: entry.time,
      at,
      today:
        at.getFullYear() === now.getFullYear() &&
        at.getMonth() === now.getMonth() &&
        at.getDate() === now.getDate(),
    });
  }

  candidates.sort((a, b) => a.at.getTime() - b.at.getTime());
  return candidates[0] || null;
}

/** Text for Settings, for example "Next reminder: today at 21:00". */
export function describeNextReminder(settings, now = new Date()) {
  const next = nextReminder(settings, now);
  if (!next) return "Reminders are off.";
  return `Next reminder: ${next.today ? "today" : "tomorrow"} at ${next.time}`;
}

/**
 * Notifications to hand to @capacitor/local-notifications.
 * `exact` false asks Android for approximate (inexact) alarms instead.
 * `allowWhileIdle` lets them fire in Doze; the two times are far apart.
 */
export function buildReminderNotifications(settings, { exact = true } = {}) {
  const reminders = remindersFromSettings(settings);
  const notifications = [];

  for (const key of REMINDER_KEYS) {
    const entry = reminders[key];
    if (!entry.enabled) continue;
    const parsed = parseTime(entry.time);
    if (!parsed) continue;

    notifications.push({
      id: REMINDER_IDS[key],
      title: REMINDER_TEXT,
      schedule: {
        on: { hour: parsed.hour, minute: parsed.minute },
        allowWhileIdle: true,
      },
      isExactNotification: exact === true,
      extra: { kind: "reminder", slot: key },
    });
  }

  return notifications;
}
