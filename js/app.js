import { storage } from "./storage.js";
import { initToday, refreshToday, reloadToday } from "./today.js";
import { initReflexio, refreshReflexio, reloadReflexio } from "./reflexio-ui.js";
import { initStats, refreshStats } from "./stats-ui.js";
import { initLock, beginLockFlow, isUnlocked, lockNow } from "./lock-ui.js";
import { initBackupUi, openImportBackup, refreshBackupUi } from "./backup-ui.js";
import { isFilePickerOpen } from "./backup-io.js";
import { initRemindersUi, reconcileReminders, refreshRemindersUi } from "./reminders-ui.js";
import { isNativePlatform, loadNativePlugins } from "./native.js";

const THEME_PATH = "settings.theme";
const THEME_COLOR = { light: "#ffffff", dark: "#0e0d0c" };
const root = document.documentElement;
const themeMeta = document.querySelector('meta[name="theme-color"]');
let native = null;

/* ---------- Theme ---------- */

function saveTheme(theme) {
  storage.set(THEME_PATH, theme);
  applyTheme(theme);
}

function applyTheme(theme) {
  root.dataset.theme = theme;
  if (themeMeta) themeMeta.setAttribute("content", THEME_COLOR[theme] || THEME_COLOR.light);
  applySystemBars(theme);
}

/** Keeps Android's status and gesture bar icons readable in both themes. */
function applySystemBars(theme) {
  if (!native || !native.SystemBars) return;
  try {
    const style = theme === "dark" ? native.SystemBarsStyle.Dark : native.SystemBarsStyle.Light;
    Promise.resolve(native.SystemBars.setStyle({ style })).catch(() => {});
  } catch (error) {
    // The bars still work with the phone's own default style.
  }
}

/** The saved theme, or null when the user has not chosen one yet. */
function savedTheme() {
  const value = storage.get(THEME_PATH);
  return value === "dark" || value === "light" ? value : null;
}

function initTheme() {
  let theme = savedTheme();
  if (!theme) {
    // First launch: follow the phone, then remember the choice.
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    saveTheme(theme);
  } else {
    applyTheme(theme);
  }
  return theme;
}

function syncThemeFromStorage() {
  const current = savedTheme();
  if (!current) return;
  applyTheme(current);
  const input = document.getElementById("theme-toggle");
  const state = document.getElementById("theme-state");
  if (input) input.checked = current === "dark";
  if (state) state.textContent = current === "dark" ? "On" : "Off";
}

function initThemeToggle(theme) {
  const input = document.getElementById("theme-toggle");
  const state = document.getElementById("theme-state");
  if (!input) return;

  const sync = (current) => {
    const isDark = current === "dark";
    input.checked = isDark;
    if (state) state.textContent = isDark ? "On" : "Off";
  };

  sync(theme);
  input.addEventListener("change", () => {
    const next = input.checked ? "dark" : "light";
    saveTheme(next);
    sync(next);
  });
}

/* ---------- Screens ---------- */

const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const screens = Array.from(document.querySelectorAll("[data-screen]"));

function showScreen(name, focusTab = false) {
  const targetTab = tabs.find((tab) => tab.dataset.target === name);
  if (!targetTab) return;

  tabs.forEach((tab) => {
    const isActive = tab === targetTab;
    tab.setAttribute("aria-selected", String(isActive));
    tab.tabIndex = isActive ? 0 : -1;
  });

  screens.forEach((screen) => {
    screen.hidden = screen.dataset.screen !== name;
  });

  if (focusTab) targetTab.focus();
}

function currentScreen() {
  const visible = screens.find((screen) => !screen.hidden);
  return visible ? visible.dataset.screen : null;
}

function initScreens() {
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => showScreen(tab.dataset.target));
  });

  const tablist = document.querySelector('[role="tablist"]');
  if (!tablist) return;

  tablist.addEventListener("keydown", (event) => {
    const keys = ["ArrowRight", "ArrowLeft", "Home", "End"];
    if (!keys.includes(event.key)) return;

    const currentIndex = tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    let nextIndex = currentIndex;

    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = tabs.length - 1;

    event.preventDefault();
    showScreen(tabs[nextIndex].dataset.target, true);
  });

  showScreen("today");
}

/* ---------- Splash ---------- */

function initSplash(onReady) {
  const splash = document.getElementById("splash");
  if (!splash) {
    onReady();
    return;
  }

  let done = false;
  const hide = () => {
    if (done) return;
    done = true;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      splash.remove();
      onReady();
      return;
    }
    // The splash fades away while the lock screen waits underneath.
    splash.classList.add("is-leaving");
    onReady();
    window.setTimeout(() => splash.remove(), 450);
  };

  window.setTimeout(hide, 1400);
}

/* ---------- Refresh and native Android behaviour ---------- */

function refreshAll() {
  refreshToday();
  refreshReflexio();
  refreshStats();
  refreshBackupUi();
  refreshRemindersUi();
}

function handleUnlocked() {
  refreshAll();
  if (native) void reconcileReminders();
}

function handleDataImported() {
  reloadToday();
  reloadReflexio();
  refreshStats();
  syncThemeFromStorage();
  refreshBackupUi();
  refreshRemindersUi();
  if (native) void reconcileReminders();
}

function minimizeOrExit() {
  if (!native) return;
  try {
    const action = native.App.minimizeApp ? native.App.minimizeApp() : native.App.exitApp();
    if (action && typeof action.catch === "function") action.catch(() => {});
  } catch (error) {
    // Nothing else to do.
  }
}

/**
 * Android back button:
 * - closes an open dialog first;
 * - on the lock screen, goes to the phone's home screen (the app stays locked);
 * - on another tab, returns to Today;
 * - on Today, goes to the home screen.
 */
function onBackButton() {
  const openDialogs = Array.from(document.querySelectorAll("dialog[open]"));
  if (openDialogs.length > 0) {
    openDialogs[openDialogs.length - 1].close();
    return;
  }
  if (!isUnlocked()) {
    minimizeOrExit();
    return;
  }
  if (currentScreen() !== "today") {
    showScreen("today");
    const todayTab = tabs.find((tab) => tab.dataset.target === "today");
    if (todayTab) todayTab.focus();
    return;
  }
  minimizeOrExit();
}

function initNativeShell() {
  if (!native) return;

  try {
    const stateListener = native.App.addListener("appStateChange", ({ isActive }) => {
      if (!isActive) {
        // Lock when the app goes to the background, except while the backup
        // file picker is open (the app is still doing the import).
        if (!isFilePickerOpen()) lockNow();
        return;
      }
      if (isUnlocked()) refreshAll();
      void reconcileReminders();
    });
    if (stateListener && typeof stateListener.catch === "function") stateListener.catch(() => {});
  } catch (error) {
    console.warn("FIDES: could not listen for app state changes.", error);
  }

  try {
    const backListener = native.App.addListener("backButton", onBackButton);
    if (backListener && typeof backListener.catch === "function") backListener.catch(() => {});
  } catch (error) {
    console.warn("FIDES: could not listen for the back button.", error);
  }
}

/* ---------- Start ---------- */

async function start() {
  try {
    await storage.ready();
  } catch (error) {
    console.warn("FIDES: storage could not be prepared.", error);
  }

  if (isNativePlatform()) {
    native = await loadNativePlugins();
  }

  storage.subscribe(syncThemeFromStorage);

  const theme = initTheme();
  initThemeToggle(theme);
  initScreens();
  initToday();
  initReflexio();
  initStats();
  initLock({ onUnlocked: handleUnlocked, onImportBackup: openImportBackup });
  initBackupUi({ onDataImported: handleDataImported });
  const remindersReady = initRemindersUi({ onNotificationTap: lockNow });
  initNativeShell();
  initSplash(beginLockFlow);

  // Midnight, a clock change or a day in another time zone must not show old data.
  window.setInterval(() => {
    if (isUnlocked()) refreshAll();
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      // Do not lock while the backup file picker is open in the packaged app.
      if (!isFilePickerOpen()) lockNow();
      return;
    }
    if (isUnlocked()) refreshAll();
  });
  window.addEventListener("pagehide", () => {
    lockNow();
    void storage.flush();
  });
  window.addEventListener("focus", () => {
    if (isUnlocked()) refreshAll();
  });

  // Let reminder setup finish without holding up the splash and lock screen.
  try {
    await remindersReady;
  } catch (error) {
    console.warn("FIDES: reminders could not be prepared.", error);
  }
}

start();
