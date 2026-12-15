import { storage } from "./storage.js";
import { initToday, refreshToday, reloadToday } from "./today.js";
import { initReflexio, refreshReflexio, reloadReflexio } from "./reflexio-ui.js";
import { initStats, refreshStats } from "./stats-ui.js";
import { initLock, beginLockFlow, isUnlocked, lockNow } from "./lock-ui.js";
import { initBackupUi, refreshBackupUi } from "./backup-ui.js";
import { isFilePickerOpen } from "./backup-io.js";

const THEME_PATH = "settings.theme";
const THEME_COLOR = { light: "#ffffff", dark: "#0e0d0c" };
const root = document.documentElement;
const themeMeta = document.querySelector('meta[name="theme-color"]');

/* ---------- Theme ---------- */

function saveTheme(theme) {
  storage.set(THEME_PATH, theme);
  applyTheme(theme);
}

function applyTheme(theme) {
  root.dataset.theme = theme;
  if (themeMeta) themeMeta.setAttribute("content", THEME_COLOR[theme] || THEME_COLOR.light);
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

/* ---------- Start ---------- */

function refreshAll() {
  refreshToday();
  refreshReflexio();
  refreshStats();
  refreshBackupUi();
}

function handleUnlocked() {
  refreshAll();
}

function handleDataImported() {
  reloadToday();
  reloadReflexio();
  refreshStats();
  syncThemeFromStorage();
  refreshBackupUi();
}

storage.subscribe(syncThemeFromStorage);

const theme = initTheme();
initThemeToggle(theme);
initScreens();
initToday();
initReflexio();
initStats();
initLock({ onUnlocked: handleUnlocked });
initBackupUi({ onDataImported: handleDataImported });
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
window.addEventListener("pagehide", lockNow);
window.addEventListener("focus", () => {
  if (isUnlocked()) refreshAll();
});
