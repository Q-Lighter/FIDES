/**
 * FIDES storage module.
 *
 * This is the only module that reads or writes saved data. Screens must use
 * this API, so the storage can be swapped later without touching the UI.
 *
 * Everything lives in one JSON document with a version number:
 *   - DATA_VERSION is the shape the app uses now.
 *   - To change the shape, raise DATA_VERSION and add one migration step per
 *     version in MIGRATIONS. Migrations run on load, in order, and never
 *     discard fields that still exist.
 *   - Missing fields are filled from the defaults. Saved values are kept.
 *   - A document from a newer version is returned as it is and is not
 *     rewritten, so an update can never destroy data.
 *   - A document that cannot be read is copied to a backup key first.
 *
 * Version 2 adds to-dos and habits:
 *   todo:  { id, title, dueDate, doneOn, createdAt }
 *   habit: { id, name, createdAt, dueDays: [{ since, days }], ticks: { "YYYY-MM-DD": true } }
 * Version 4 stores Reflexio by local date:
 *   moods:       { "YYYY-MM-DD": moodId }
 *   reflections: { "YYYY-MM-DD": text }   keyed by the week's Monday
 * Version 5 adds the security section:
 *   security: {
 *     pin, recovery,          // salted PBKDF2 hash records, or null; never the PIN itself
 *     guard,                 // wrong-PIN wait state
 *     backup                 // last backup date and last reminder date
 *   }
 * The security section is never part of a backup file.
 * Version 6 adds the two daily reminders to settings:
 *   settings.reminders: {
 *     morning: { enabled, time },   // time is "HH:MM" local time, default 08:00
 *     evening: { enabled, time }    // default 21:00
 *   }
 *
 * On Android the document is kept in Capacitor Preferences, a native store
 * that survives WebView storage cleanup. In a browser it stays in
 * localStorage. Both sit behind this module, so screens never know which is used.
 */

import { isISODate, localISO, startOfWeek } from "./dates.js";
import { freshGuard, normalizeGuard } from "./pin.js";
import { isMoodId } from "./reflexio.js";
import { isNativePlatform, loadNativePlugins } from "./native.js";
import { normalizeReminders } from "./reminders.js";

/** Current data version. */
export const DATA_VERSION = 6;

const STORAGE_KEY = "fides.data";
const BACKUP_KEY = "fides.data.unreadable";

/** @returns {object} A fresh document with default values. */
function createDefaultState() {
  return {
    version: DATA_VERSION,
    createdAt: new Date().toISOString(),
    settings: {
      theme: null, // "light" | "dark"; null = not chosen yet, follow the phone
      reminders: normalizeReminders(null),
    },
    todos: [],
    habits: [],
    habitsArchive: [],
    moods: {},
    reflections: {},
    security: createDefaultSecurity(),
  };
}

function createDefaultSecurity() {
  return {
    pin: null,
    recovery: null,
    guard: freshGuard(),
    backup: { lastAt: null, lastPromptOn: null },
  };
}

/**
 * Migration steps, keyed by the version they produce.
 * @type {Record<number, (data: object) => object>}
 */
const MIGRATIONS = {
  2: (data) => ({
    ...data,
    // Version 1 saved these as empty arrays. The entry shape guard in
    // normalize() is new, so no saved values need to change here.
    todos: Array.isArray(data.todos) ? data.todos : [],
    habits: Array.isArray(data.habits) ? data.habits : [],
  }),
  3: (data) => ({
    ...data,
    // Version 3 adds pauses and the streak reset fields.
    habits: (Array.isArray(data.habits) ? data.habits : []).map((habit) => ({
      ...habit,
      pauses: Array.isArray(habit.pauses) ? habit.pauses : [],
      streakStart: habit.streakStart || habit.createdAt,
      bestFloor: Number.isFinite(habit.bestFloor) ? habit.bestFloor : 0,
    })),
    habitsArchive: Array.isArray(data.habitsArchive) ? data.habitsArchive : [],
  }),
  4: (data) => ({
    ...data,
    // Version 4 starts Reflexio: one mood per local date and a weekly note
    // for each Monday to Sunday week, keyed by the week's Monday.
    moods: isPlainObject(data.moods) ? data.moods : {},
    reflections: isPlainObject(data.reflections) ? data.reflections : {},
  }),
  5: (data) => ({
    ...data,
    // Version 5 adds the PIN, recovery hash, wrong-PIN wait and backup dates.
    security: isPlainObject(data.security) ? data.security : {},
  }),
  6: (data) => ({
    ...data,
    // Version 6 adds the morning and evening reminder settings.
    settings: {
      ...(isPlainObject(data.settings) ? data.settings : {}),
      reminders: isPlainObject(data.settings) && isPlainObject(data.settings.reminders)
        ? data.settings.reminders
        : {},
    },
  }),
};

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clone(value) {
  if (typeof structuredClone === "function") return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

/* ---------- Entry shapes ---------- */

function normalizeTodo(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.title !== "string") return null;
  const title = raw.title.trim();
  if (!title) return null;

  return {
    id: raw.id,
    title,
    dueDate: isISODate(raw.dueDate) ? raw.dueDate : null,
    doneOn: isISODate(raw.doneOn) ? raw.doneOn : null,
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
  };
}

function normalizeHabit(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== "string" || typeof raw.name !== "string") return null;
  const name = raw.name.trim();
  if (!name) return null;

  const history = Array.isArray(raw.dueDays) ? raw.dueDays : [];
  const dueDays = history
    .filter((entry) => isPlainObject(entry) && isISODate(entry.since) && Array.isArray(entry.days))
    .map((entry) => ({
      since: entry.since,
      days: [...new Set(entry.days.map(Number).filter((day) => day >= 1 && day <= 7))].sort(
        (a, b) => a - b,
      ),
    }))
    .filter((entry) => entry.days.length > 0)
    .sort((a, b) => a.since.localeCompare(b.since));

  const ticks = {};
  if (isPlainObject(raw.ticks)) {
    for (const [day, value] of Object.entries(raw.ticks)) {
      if (value && isISODate(day)) ticks[day] = true;
    }
  }

  const pauses = (Array.isArray(raw.pauses) ? raw.pauses : [])
    .filter((entry) => isPlainObject(entry) && isISODate(entry.start))
    .map((entry) => ({ start: entry.start, end: isISODate(entry.end) ? entry.end : null }))
    .filter((entry) => entry.end === null || entry.end >= entry.start)
    .sort((a, b) => a.start.localeCompare(b.start));

  const createdAt = isISODate(raw.createdAt) ? raw.createdAt : (dueDays[0]?.since ?? localISO());

  return {
    id: raw.id,
    name,
    createdAt,
    dueDays,
    ticks,
    pauses,
    streakStart: isISODate(raw.streakStart) ? raw.streakStart : createdAt,
    bestFloor: Number.isFinite(raw.bestFloor) && raw.bestFloor > 0 ? Math.floor(raw.bestFloor) : 0,
  };
}

function normalizeArchived(raw) {
  const habit = normalizeHabit(raw);
  if (!habit) return null;

  return {
    ...habit,
    removedAt: isISODate(raw.removedAt) ? raw.removedAt : habit.createdAt,
    currentStreak:
      Number.isFinite(raw.currentStreak) && raw.currentStreak > 0
        ? Math.floor(raw.currentStreak)
        : 0,
    bestStreak:
      Number.isFinite(raw.bestStreak) && raw.bestStreak > 0 ? Math.floor(raw.bestStreak) : 0,
  };
}

function normalizeMoods(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [day, mood] of Object.entries(raw)) {
    if (isISODate(day) && isMoodId(mood)) out[day] = mood;
  }
  return out;
}

function normalizeReflections(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [week, text] of Object.entries(raw)) {
    if (!isISODate(week) || typeof text !== "string") continue;
    if (startOfWeek(week) !== week) continue;
    if (text.trim() === "") continue;
    out[week] = text;
  }
  return out;
}

function normalizeHashRecord(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.salt !== "string" || typeof raw.hash !== "string") return null;
  if (!Number.isInteger(raw.iterations) || raw.iterations <= 0) return null;
  return { salt: raw.salt, hash: raw.hash, iterations: raw.iterations };
}

function normalizeSecurity(raw) {
  const defaults = createDefaultSecurity();
  if (!isPlainObject(raw)) return defaults;
  const backup = isPlainObject(raw.backup) ? raw.backup : {};

  return {
    pin: normalizeHashRecord(raw.pin),
    recovery: normalizeHashRecord(raw.recovery),
    guard: normalizeGuard(raw.guard),
    backup: {
      lastAt:
        typeof backup.lastAt === "string" && !Number.isNaN(Date.parse(backup.lastAt))
          ? backup.lastAt
          : null,
      lastPromptOn: isISODate(backup.lastPromptOn) ? backup.lastPromptOn : null,
    },
  };
}

/* ---------- Adapter: the only place that touches the device storage ---------- */

const memoryStore = new Map();
let useLocalStorage = false;
let nativeBackend = null;
let nativeWriteChain = Promise.resolve();
let readyPromise = null;

try {
  const probe = "__fides_probe__";
  window.localStorage.setItem(probe, "1");
  window.localStorage.removeItem(probe);
  useLocalStorage = true;
} catch (error) {
  console.warn("FIDES: local storage is not available. Data is kept in memory only.", error);
}

/** Writes one key to Capacitor Preferences, one write after another. */
function queueNativeWrite(key, text) {
  if (!nativeBackend) return;
  nativeWriteChain = nativeWriteChain
    .then(() => nativeBackend.set(key, text))
    .catch((error) => {
      console.warn("FIDES: data could not be saved to the device store.", error);
    });
}

const adapter = {
  read() {
    if (nativeBackend) return memoryStore.has(STORAGE_KEY) ? memoryStore.get(STORAGE_KEY) : null;
    if (useLocalStorage) return window.localStorage.getItem(STORAGE_KEY);
    return memoryStore.has(STORAGE_KEY) ? memoryStore.get(STORAGE_KEY) : null;
  },
  write(text) {
    if (nativeBackend) {
      // Keep the current document in memory for synchronous reads, and queue
      // the native write. Preferences is durable between app restarts.
      memoryStore.set(STORAGE_KEY, text);
      queueNativeWrite(STORAGE_KEY, text);
      return;
    }
    if (useLocalStorage) {
      window.localStorage.setItem(STORAGE_KEY, text);
      return;
    }
    memoryStore.set(STORAGE_KEY, text);
  },
  backupUnreadable(text) {
    if (!text) return;
    try {
      if (nativeBackend) {
        memoryStore.set(BACKUP_KEY, text);
        queueNativeWrite(BACKUP_KEY, text);
      } else if (useLocalStorage) window.localStorage.setItem(BACKUP_KEY, text);
      else memoryStore.set(BACKUP_KEY, text);
    } catch (error) {
      console.warn("FIDES: could not save a copy of unreadable data.", error);
    }
  },
};

/* ---------- Document helpers ---------- */

function normalize(raw) {
  const defaults = createDefaultState();
  const out = { ...defaults, ...raw };

  const savedSettings = isPlainObject(raw.settings) ? raw.settings : {};
  out.settings = {
    ...defaults.settings,
    ...savedSettings,
    reminders: normalizeReminders(savedSettings.reminders),
  };
  out.createdAt = typeof raw.createdAt === "string" ? raw.createdAt : defaults.createdAt;

  for (const key of ["todos", "habits", "habitsArchive"]) {
    if (!Array.isArray(out[key])) out[key] = defaults[key];
  }
  for (const key of ["moods", "reflections"]) {
    if (!isPlainObject(out[key])) out[key] = defaults[key];
  }

  out.todos = out.todos.map(normalizeTodo).filter(Boolean);
  out.habits = out.habits.map(normalizeHabit).filter(Boolean);
  out.habitsArchive = out.habitsArchive.map(normalizeArchived).filter(Boolean);
  out.moods = normalizeMoods(out.moods);
  out.reflections = normalizeReflections(out.reflections);
  out.security = normalizeSecurity(out.security);

  return out;
}

function readDocument() {
  const text = adapter.read();
  if (!text) return null;

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    console.warn("FIDES: saved data could not be read. A copy is kept in " + BACKUP_KEY + ".", error);
    adapter.backupUnreadable(text);
    return null;
  }

  if (!isPlainObject(parsed)) {
    console.warn("FIDES: saved data has an unexpected shape. A copy is kept in " + BACKUP_KEY + ".");
    adapter.backupUnreadable(text);
    return null;
  }

  const storedVersion = Number.isInteger(parsed.version) ? parsed.version : 0;

  if (storedVersion > DATA_VERSION) {
    // Data from a newer app version: read it, do not change it.
    console.warn("FIDES: saved data is newer than this app. It will not be changed.");
    return { data: normalize(parsed), keepVersion: true };
  }

  let data = parsed;
  for (let version = storedVersion; version < DATA_VERSION; version += 1) {
    const step = MIGRATIONS[version + 1];
    if (typeof step === "function") data = step(data);
  }

  // The document now has the current shape, so it carries the current version.
  const migrated = normalize(data);
  migrated.version = DATA_VERSION;
  return { data: migrated, keepVersion: false };
}

/* ---------- Path helpers ---------- */

function getValue(target, path) {
  return path.split(".").reduce((value, key) => {
    return isPlainObject(value) && key in value ? value[key] : undefined;
  }, target);
}

function setValue(target, path, value) {
  const keys = path.split(".");
  let current = target;
  for (let index = 0; index < keys.length - 1; index += 1) {
    const key = keys[index];
    if (!isPlainObject(current[key])) current[key] = {};
    current = current[key];
  }
  current[keys[keys.length - 1]] = value;
}

/* ---------- Public API ---------- */

let state = null;
const listeners = new Set();

function ensureLoaded() {
  if (state) return;
  const result = readDocument();
  if (result) {
    state = result.data;
    if (!result.keepVersion) persist();
  } else {
    state = createDefaultState();
    persist();
  }
}

function persist() {
  try {
    adapter.write(JSON.stringify(state));
  } catch (error) {
    console.warn("FIDES: data could not be saved.", error);
  }
}

function notify() {
  const snapshot = storage.state();
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (error) {
      console.error("FIDES: a storage listener failed.", error);
    }
  });
}

export const storage = {
  /**
   * Loads the document once, from Capacitor Preferences in the Android app or
   * from localStorage in a browser. Call and await this before other screens
   * start. Safe to call many times.
   */
  async ready() {
    if (!readyPromise) {
      readyPromise = (async () => {
        if (isNativePlatform()) {
          try {
            const native = await loadNativePlugins();
            if (native && native.Preferences) {
              const saved = await native.Preferences.get({ key: STORAGE_KEY });
              if (saved && typeof saved.value === "string") {
                memoryStore.set(STORAGE_KEY, saved.value);
              }
              const unreadable = await native.Preferences.get({ key: BACKUP_KEY });
              if (unreadable && typeof unreadable.value === "string") {
                memoryStore.set(BACKUP_KEY, unreadable.value);
              }
              nativeBackend = {
                set: (key, value) => native.Preferences.set({ key, value }),
                remove: (key) => native.Preferences.remove({ key }),
              };
            }
          } catch (error) {
            console.warn("FIDES: native storage could not be read. Browser storage is used instead.", error);
            nativeBackend = null;
          }
        }
        ensureLoaded();
        return storage.state();
      })();
    }
    return readyPromise;
  },

  /** Waits for queued native writes to finish. */
  flush() {
    return nativeWriteChain;
  },

  /** Loads the document once. Safe to call many times. */
  init() {
    ensureLoaded();
    return storage.state();
  },

  /** @returns {object} A copy of the whole document. Changes to it are not saved. */
  state() {
    ensureLoaded();
    return clone(state);
  },

  /**
   * @param {string} path Dotted path, for example "settings.theme".
   * @param {*} fallback Value to use when nothing is saved.
   */
  get(path, fallback = null) {
    ensureLoaded();
    const value = getValue(state, path);
    return value === undefined ? fallback : value;
  },

  /** Sets one value and saves at once. */
  set(path, value) {
    ensureLoaded();
    setValue(state, path, value);
    persist();
    notify();
    return value;
  },

  /** Saves a whole document. */
  replace(nextState) {
    state = normalize(isPlainObject(nextState) ? nextState : {});
    state.version = DATA_VERSION;
    persist();
    notify();
    return storage.state();
  },

  /**
   * Replaces the saved data from an imported backup.
   * Older backup versions are migrated. The device PIN, recovery code hash,
   * wrong-PIN wait and backup dates stay as they are on this device.
   */
  importData(raw) {
    ensureLoaded();
    if (!isPlainObject(raw)) {
      return { ok: false, code: "damaged", reason: "The backup data is damaged. Nothing was changed." };
    }

    const incomingVersion = Number.isInteger(raw.version) ? raw.version : DATA_VERSION;
    if (incomingVersion > DATA_VERSION) {
      return {
        ok: false,
        code: "newer",
        reason: "This backup comes from a newer version of FIDES. Nothing was changed.",
      };
    }

    let data = { ...raw };
    for (let version = incomingVersion; version < DATA_VERSION; version += 1) {
      const step = MIGRATIONS[version + 1];
      if (typeof step === "function") data = step(data);
    }

    const normalized = normalize(data);
    normalized.version = DATA_VERSION;
    // Never take security from a backup; keep the ones on this device.
    normalized.security = normalizeSecurity(state.security);
    state = normalized;
    persist();
    notify();
    return { ok: true, state: storage.state() };
  },

  /** Erases all saved data, including the PIN and recovery code. */
  resetAll() {
    state = createDefaultState();
    persist();
    notify();
    return storage.state();
  },

  /** Calls back with a copy of the document after every change. */
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** Name of the saved document, for backup export in a later stage. */
  key: STORAGE_KEY,
};
