/**
 * Settings reminders: two daily local notifications on Android.
 *
 * The plugin work happens only in the packaged app. In a normal browser the
 * controls are shown as unavailable and the rest of the app is unchanged.
 * Notification text is exactly "Time to check in" for both reminders.
 */

import { storage } from "./storage.js";
import { isNativePlatform, loadNativePlugins } from "./native.js";
import {
  REMINDER_IDS,
  REMINDER_KEYS,
  buildReminderNotifications,
  describeNextReminder,
  isValidTime,
  normalizeReminders,
  remindersFromSettings,
} from "./reminders.js";

const dom = {};
let native = null;
let available = false;
let permission = "prompt"; // "granted" | "denied" | "prompt" | "prompt-with-rationale"
let exact = "denied"; // exact_alarm from the plugin: "granted" | "denied" | "prompt"
let pendingPermissionKey = null; // reminder the user just tried to turn on
let reconcileChain = Promise.resolve();
let onNotificationTap = () => {};

function $(id) {
  return document.getElementById(id);
}

function show(node, visible) {
  if (node) node.hidden = !visible;
}

function setMessage(text) {
  if (!dom.message) return;
  dom.message.textContent = text || "";
  dom.message.hidden = !text;
}

/* ---------- Start ---------- */

export async function initRemindersUi(options = {}) {
  onNotificationTap = typeof options.onNotificationTap === "function" ? options.onNotificationTap : () => {};

  dom.morningToggle = $("reminder-morning-toggle");
  dom.morningTime = $("reminder-morning-time");
  dom.eveningToggle = $("reminder-evening-toggle");
  dom.eveningTime = $("reminder-evening-time");
  dom.next = $("next-reminder");
  dom.unsupported = $("reminder-unsupported");
  dom.message = $("reminder-message");
  dom.exactStatus = $("exact-alarm-status");
  dom.exactRow = $("exact-settings-row");
  dom.allowExact = $("allow-exact");
  dom.permissionBlock = $("permission-explain");
  dom.permissionAllow = $("permission-allow");
  dom.permissionNotNow = $("permission-not-now");
  dom.blocked = $("notification-blocked");
  dom.settingsRow = $("notification-settings-row");
  dom.openSettings = $("open-notification-settings");

  if (!dom.morningToggle) return;

  wire();

  if (!isNativePlatform()) {
    available = false;
    render();
    return;
  }

  native = await loadNativePlugins();
  if (!native) {
    available = false;
    render();
    setMessage("Reminders are not available on this device.");
    return;
  }
  available = true;

  // Tapping a reminder opens FIDES. The app asks for the PIN as usual.
  try {
    await native.LocalNotifications.addListener("localNotificationActionPerformed", () => {
      try {
        onNotificationTap();
      } catch (error) {
        console.warn("FIDES: could not handle the notification tap.", error);
      }
    });
  } catch (error) {
    console.warn("FIDES: could not listen for notification taps.", error);
  }

  refreshRemindersUi();
  await reconcileReminders();
}

/* ---------- Read and save settings ---------- */

function currentReminders() {
  return remindersFromSettings(storage.get("settings", {}));
}

function saveReminders(next) {
  storage.set("settings.reminders", normalizeReminders(next));
  refreshRemindersUi();
}

function toggleFor(key) {
  return key === "morning" ? dom.morningToggle : dom.eveningToggle;
}

function timeFor(key) {
  return key === "morning" ? dom.morningTime : dom.eveningTime;
}

/* ---------- Render ---------- */

/** Updates the controls, next reminder time and status notes. */
export function refreshRemindersUi() {
  if (!dom.morningToggle) return;
  const reminders = currentReminders();

  for (const key of REMINDER_KEYS) {
    const toggle = toggleFor(key);
    const time = timeFor(key);
    if (toggle) {
      toggle.checked = reminders[key].enabled;
      toggle.disabled = !available;
    }
    if (time) {
      time.disabled = !available;
      if (document.activeElement !== time) time.value = reminders[key].time;
    }
  }

  if (dom.next) dom.next.textContent = describeNextReminder({ reminders }, new Date());
  show(dom.unsupported, !available && !isNativePlatform());

  renderStatus(reminders);
}

function renderStatus(reminders) {
  if (!available) {
    show(dom.exactStatus, false);
    show(dom.exactRow, false);
    show(dom.permissionBlock, false);
    show(dom.blocked, false);
    show(dom.settingsRow, false);
    return;
  }

  const anyEnabled = REMINDER_KEYS.some((key) => reminders[key].enabled);

  // Which kind of reminder times Android is using right now.
  show(dom.exactStatus, true);
  if (dom.exactStatus) {
    dom.exactStatus.textContent =
      exact === "granted"
        ? "Exact times are on."
        : "Approximate times are on. Android can send reminders a few minutes late.";
  }
  show(dom.exactRow, exact !== "granted");

  // Permission explanation: shown when the user turns one on, or when a
  // reminder is on but notifications are not allowed yet.
  const asking = pendingPermissionKey !== null;
  const needsPermission = permission === "granted" ? false : asking || (anyEnabled && permission !== "denied");
  show(dom.permissionBlock, needsPermission);
  if (dom.permissionBlock && needsPermission) {
    dom.permissionBlock.setAttribute("role", "region");
    dom.permissionBlock.setAttribute("aria-label", "Notification permission");
  }

  // Refused notification permission: clear note and a way to phone settings.
  const blocked = permission === "denied";
  if (dom.blocked) {
    dom.blocked.textContent = blocked
      ? "Notifications are off for FIDES. Reminders cannot show until you allow notifications in your phone's settings."
      : "";
  }
  show(dom.blocked, blocked);
  show(dom.settingsRow, blocked);
}

/* ---------- Native status and scheduling ---------- */

async function readNativeStatus() {
  try {
    const result = await native.LocalNotifications.checkPermissions();
    permission = result && result.display ? result.display : "prompt";
  } catch (error) {
    console.warn("FIDES: could not check notification permission.", error);
  }

  try {
    if (typeof native.LocalNotifications.checkExactNotificationSetting === "function") {
      const result = await native.LocalNotifications.checkExactNotificationSetting();
      exact = result && result.exact_alarm ? result.exact_alarm : "denied";
    } else {
      exact = "denied";
    }
  } catch (error) {
    // On Android before 12 exact alarms need no permission; if the check is
    // not available, use approximate times and say so in Settings.
    exact = "denied";
  }
}

async function runReconcile() {
  if (!available || !native) {
    refreshRemindersUi();
    return;
  }

  await readNativeStatus();

  if (
    permission === "granted" &&
    dom.message &&
    !dom.message.hidden &&
    /^Notifications are off/.test(dom.message.textContent)
  ) {
    setMessage("");
  }

  const ids = REMINDER_KEYS.map((key) => ({ id: REMINDER_IDS[key] }));
  try {
    await native.LocalNotifications.cancel({ notifications: ids });
    if (permission === "granted") {
      const reminders = currentReminders();
      const notifications = buildReminderNotifications({ reminders }, { exact: exact === "granted" });
      if (notifications.length > 0) {
        const result = await native.LocalNotifications.schedule({ notifications });
        if (result && result.warning && result.warning.code === "OS-PLUG-LNOT-0017") {
          // The plugin had to fall back to inexact alarms.
          exact = "denied";
        }
      }
    }
  } catch (error) {
    console.warn("FIDES: reminders could not be scheduled.", error);
    setMessage("Reminders could not be scheduled. Check notification settings and try again.");
  }

  refreshRemindersUi();
}

/**
 * Checks permission and exact-alarm status, then replaces the two scheduled
 * reminders with the current settings. Safe to call on start, unlock and resume.
 */
export function reconcileReminders() {
  reconcileChain = reconcileChain.then(runReconcile, runReconcile);
  return reconcileChain;
}

/* ---------- User actions ---------- */

async function onToggle(key, input) {
  if (!available) {
    input.checked = false;
    return;
  }
  setMessage("");
  const reminders = currentReminders();

  if (!input.checked) {
    pendingPermissionKey = pendingPermissionKey === key ? null : pendingPermissionKey;
    reminders[key].enabled = false;
    saveReminders(reminders);
    await reconcileReminders();
    return;
  }

  // Turning on. Check permission first; never ask automatically from storage.
  try {
    const result = await native.LocalNotifications.checkPermissions();
    permission = result && result.display ? result.display : "prompt";
  } catch (error) {
    permission = "denied";
  }

  if (permission === "granted") {
    pendingPermissionKey = null;
    reminders[key].enabled = true;
    saveReminders(reminders);
    await reconcileReminders();
    return;
  }

  // Put the switch back until permission is given. Show a calm explanation
  // first, then the phone's own prompt only after "Allow notifications".
  input.checked = false;
  if (permission === "denied") {
    pendingPermissionKey = null;
    setMessage("Allow notifications in your phone's settings first.");
    refreshRemindersUi();
    return;
  }

  pendingPermissionKey = key;
  refreshRemindersUi();
  if (dom.permissionAllow) dom.permissionAllow.focus();
}

async function onPermissionAllow() {
  if (!available) return;
  const key = pendingPermissionKey;
  dom.permissionAllow.disabled = true;
  try {
    const result = await native.LocalNotifications.requestPermissions();
    permission = result && result.display ? result.display : "denied";
  } catch (error) {
    permission = "denied";
  } finally {
    if (dom.permissionAllow) dom.permissionAllow.disabled = false;
  }

  pendingPermissionKey = null;

  if (permission === "granted") {
    if (key) {
      const reminders = currentReminders();
      reminders[key].enabled = true;
      saveReminders(reminders);
    }
    setMessage("");
    await reconcileReminders();
  } else {
    refreshRemindersUi();
    setMessage("Notifications are off. You can turn them on in your phone's settings.");
  }
}

function onPermissionNotNow() {
  pendingPermissionKey = null;
  setMessage("");
  refreshRemindersUi();
}

async function onOpenNotificationSettings() {
  if (!available) return;
  try {
    await native.Fides.openNotificationSettings();
  } catch (error) {
    console.warn("FIDES: could not open notification settings.", error);
    setMessage("The phone's settings could not be opened.");
  }
}

async function onAllowExact() {
  if (!available) return;
  setMessage("");
  try {
    const result = await native.LocalNotifications.changeExactNotificationSetting();
    if (result && result.exact_alarm) exact = result.exact_alarm;
  } catch (error) {
    console.warn("FIDES: could not check exact alarm settings.", error);
  }
  await reconcileReminders();
}

async function onTimeChange(key, input) {
  const value = input.value;
  const reminders = currentReminders();
  if (!isValidTime(value)) {
    input.value = reminders[key].time;
    setMessage("Enter a time, for example 08:00.");
    return;
  }
  if (reminders[key].time === value) return;

  setMessage("");
  reminders[key].time = value;
  saveReminders(reminders);
  await reconcileReminders();
  setMessage("Reminder time saved.");
}

/* ---------- Wiring ---------- */

function wire() {
  dom.morningToggle.addEventListener("change", () => onToggle("morning", dom.morningToggle));
  dom.eveningToggle.addEventListener("change", () => onToggle("evening", dom.eveningToggle));
  dom.morningTime.addEventListener("change", () => onTimeChange("morning", dom.morningTime));
  dom.eveningTime.addEventListener("change", () => onTimeChange("evening", dom.eveningTime));
  dom.permissionAllow.addEventListener("click", onPermissionAllow);
  dom.permissionNotNow.addEventListener("click", onPermissionNotNow);
  dom.openSettings.addEventListener("click", onOpenNotificationSettings);
  dom.allowExact.addEventListener("click", onAllowExact);
}
