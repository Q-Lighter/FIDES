/**
 * Settings backup section and the monthly reminder on Today.
 *
 * File saving and opening happen only through js/backup-io.js. Backup content
 * and encryption live in js/backup.js. Saved data goes through storage.
 */

import { storage } from "./storage.js";
import { formatMedium, localISO } from "./dates.js";
import {
  buildBackup,
  decodeBackupFile,
  encodeBackup,
  parseBackupFile,
  shouldShowBackupReminder,
  summarizeBackup,
} from "./backup.js";
import { openTextFile, saveTextFile } from "./backup-io.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const dom = {};

let onDataImported = () => {};
let reminderVisible = false;
let exportBusy = false;
let importBusy = false;
let importMode = null; // "password" | "summary" | "problem"
let importText = "";
let importBackup = null;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

/* ---------- Start ---------- */

export function initBackupUi(options = {}) {
  onDataImported = typeof options.onDataImported === "function" ? options.onDataImported : () => {};

  dom.reminder = document.getElementById("backup-reminder");
  dom.reminderText = document.getElementById("backup-reminder-text");
  dom.reminderBackup = document.getElementById("backup-reminder-backup");
  dom.reminderDismiss = document.getElementById("backup-reminder-dismiss");

  dom.lastBackup = document.getElementById("last-backup");
  dom.backupMessage = document.getElementById("backup-message");
  dom.exportButton = document.getElementById("export-backup");
  dom.importButton = document.getElementById("import-backup");

  dom.exportDialog = document.getElementById("export-dialog");
  dom.exportForm = document.getElementById("export-form");
  dom.exportProtect = document.getElementById("export-protect");
  dom.exportPasswordBlock = document.getElementById("export-password-block");
  dom.exportPassword = document.getElementById("export-password");
  dom.exportConfirm = document.getElementById("export-confirm");
  dom.exportError = document.getElementById("export-error");
  dom.exportSubmit = document.getElementById("export-submit");

  dom.importDialog = document.getElementById("import-dialog");
  dom.importForm = document.getElementById("import-form");
  dom.importLead = document.getElementById("import-lead");
  dom.importError = document.getElementById("import-error");
  dom.importPasswordBlock = document.getElementById("import-password-block");
  dom.importPassword = document.getElementById("import-password");
  dom.importSummary = document.getElementById("import-summary");
  dom.importSubmit = document.getElementById("import-submit");
  dom.importCancel = document.getElementById("import-cancel");

  wire();
  storage.subscribe(() => refreshBackupUi());
  refreshBackupUi();
}

/** Called after unlock and when the day changes. */
export function refreshBackupUi() {
  if (!dom.lastBackup) return;
  const security = storage.get("security", {});
  const backup = security.backup || {};

  dom.lastBackup.textContent = backup.lastAt
    ? formatMedium(localISO(new Date(backup.lastAt)))
    : "Never";

  updateReminder(backup);
}

/* ---------- Monthly reminder on Today ---------- */

function hideReminder() {
  reminderVisible = false;
  if (dom.reminder) dom.reminder.hidden = true;
}

function updateReminder(backup) {
  const app = document.getElementById("app");
  if (!app || app.hidden || !dom.reminder) return;

  const today = localISO();
  const nowMs = Date.now();
  const due = shouldShowBackupReminder({
    lastAt: backup.lastAt || null,
    lastPromptOn: backup.lastPromptOn || null,
    today,
    nowMs,
  });

  if (!due) {
    // Hide the banner once a recent backup exists. Otherwise leave it as it is
    // for the rest of today, so it does not flash on every tick.
    const recent =
      backup.lastAt && Number.isFinite(Date.parse(backup.lastAt))
        ? nowMs - Date.parse(backup.lastAt) <= 30 * DAY_MS
        : false;
    if (reminderVisible && recent) hideReminder();
    return;
  }

  // Mark it shown today before showing, so it never shows twice in one day.
  storage.set("security.backup.lastPromptOn", today);
  dom.reminderText.textContent = backup.lastAt
    ? "Your last backup was over 30 days ago."
    : "You have no backup yet.";
  dom.reminder.hidden = false;
  reminderVisible = true;
}

function showMessage(text) {
  if (!dom.backupMessage) return;
  dom.backupMessage.textContent = text;
  dom.backupMessage.hidden = false;
}

/* ---------- Export ---------- */

function syncExportProtect() {
  const protect = dom.exportProtect.checked;
  dom.exportPasswordBlock.hidden = !protect;
  if (!protect) {
    dom.exportPassword.value = "";
    dom.exportConfirm.value = "";
  }
}

function openExportDialog() {
  dom.exportForm.reset();
  dom.exportProtect.checked = false;
  syncExportProtect();
  dom.exportError.hidden = true;
  dom.exportError.textContent = "";
  dom.exportSubmit.disabled = false;
  dom.exportDialog.showModal();
  dom.exportProtect.focus();
}

async function onExportSubmit(event) {
  event.preventDefault();
  if (exportBusy) return;
  dom.exportError.hidden = true;

  const protect = dom.exportProtect.checked;
  const password = dom.exportPassword.value;

  if (protect) {
    if (!password) {
      showError(dom.exportError, "Enter a password, or turn off password protection.");
      dom.exportPassword.focus();
      return;
    }
    if (password !== dom.exportConfirm.value) {
      showError(dom.exportError, "The two passwords do not match.");
      dom.exportConfirm.value = "";
      dom.exportConfirm.focus();
      return;
    }
  }

  exportBusy = true;
  dom.exportSubmit.disabled = true;
  try {
    const now = new Date();
    const exportedAt = now.toISOString();
    const backup = buildBackup(storage.state(), exportedAt);
    const text = await encodeBackup(backup, protect ? password : "");
    const saved = await saveTextFile(`fides-backup-${localISO(now)}.json`, text);
    if (dom.exportDialog.open) dom.exportDialog.close();
    if (!saved) {
      showMessage("Export cancelled. Nothing was saved.");
      return;
    }
    storage.set("security.backup.lastAt", exportedAt);
    showMessage("Backup saved.");
    refreshBackupUi();
  } catch (error) {
    showError(dom.exportError, "The backup could not be saved. Try again.");
  } finally {
    exportBusy = false;
    dom.exportSubmit.disabled = false;
  }
}

function showError(node, message) {
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
}

/* ---------- Import ---------- */

function openImportDialog(mode, lead, error = "") {
  importMode = mode;
  dom.importLead.textContent = lead;
  dom.importError.textContent = error;
  dom.importError.hidden = !error;
  dom.importPasswordBlock.hidden = mode !== "password";
  dom.importPassword.value = "";
  dom.importSummary.hidden = mode !== "summary";
  dom.importSubmit.hidden = mode === "problem";
  dom.importCancel.textContent = mode === "problem" ? "Close" : "Cancel";

  if (mode === "password") dom.importSubmit.textContent = "Open backup";
  if (mode === "summary") dom.importSubmit.textContent = "Replace current data";
  dom.importSubmit.disabled = false;

  if (!dom.importDialog.open) dom.importDialog.showModal();
  if (mode === "password") dom.importPassword.focus();
  else if (mode === "problem") dom.importCancel.focus();
}

function showImportProblem(reason) {
  importBackup = null;
  importText = "";
  openImportDialog("problem", "This backup was not imported.", reason);
}

function showImportSummary(backup) {
  const summary = summarizeBackup(backup);
  const exportedDate = Number.isNaN(Date.parse(backup.exportedAt))
    ? backup.exportedAt
    : formatMedium(localISO(new Date(backup.exportedAt)));
  const range = summary.from
    ? `${formatMedium(summary.from)} – ${formatMedium(summary.to)}`
    : "None";

  const lines = [
    `Exported: ${exportedDate} (data version ${summary.version})`,
    `Habits: ${summary.habits} current, ${summary.archived} archived`,
    `To-dos: ${summary.todos}`,
    `Moods: ${summary.moods} days`,
    `Weekly notes: ${summary.notes}`,
    `Dates: ${range}`,
    "This replaces all current data on this device. Your PIN stays the same.",
  ];
  dom.importSummary.replaceChildren(...lines.map((line) => el("p", { text: line })));
  openImportDialog("summary", "Check this summary. Nothing changes until you confirm.");
}

/** Opens the import file picker from Settings or from the first-run offer. */
export function openImportBackup() {
  if (importBusy) return;
  return onImportClick();
}

async function onImportClick() {
  if (importBusy) return;
  dom.backupMessage.hidden = true;

  let file = null;
  try {
    file = await openTextFile();
  } catch (error) {
    file = { name: "", text: null };
  }
  if (!file) return;

  if (typeof file.text !== "string") {
    showImportProblem("The file could not be read. Nothing was changed.");
    return;
  }

  const parsed = parseBackupFile(file.text);
  if (!parsed.ok) {
    showImportProblem(parsed.reason);
    return;
  }

  importText = file.text;
  importBackup = null;

  if (parsed.encrypted) {
    openImportDialog(
      "password",
      `This backup (${file.name}) is protected with a password. Enter the password to open it.`,
    );
  } else {
    importBackup = parsed.backup;
    showImportSummary(parsed.backup);
  }
}

async function onImportSubmit(event) {
  event.preventDefault();
  if (importBusy) return;

  if (importMode === "password") {
    const password = dom.importPassword.value;
    if (!password) {
      showError(dom.importError, "Enter the password for this backup.");
      dom.importPassword.focus();
      return;
    }

    importBusy = true;
    dom.importSubmit.disabled = true;
    try {
      const result = await decodeBackupFile(importText, password);
      if (!result.ok) {
        showError(dom.importError, result.reason || "The backup could not be opened. Nothing was changed.");
        dom.importPassword.focus();
        dom.importPassword.select();
        return;
      }
      importBackup = result.backup;
      showImportSummary(result.backup);
    } catch (error) {
      showError(dom.importError, "The backup could not be opened. Nothing was changed.");
    } finally {
      importBusy = false;
      dom.importSubmit.disabled = false;
    }
    return;
  }

  if (importMode === "summary" && importBackup) {
    importBusy = true;
    dom.importSubmit.disabled = true;
    try {
      const result = storage.importData({
        ...importBackup.data,
        version: importBackup.version,
      });
      if (!result.ok) {
        showError(dom.importError, result.reason || "The backup was not imported. Nothing was changed.");
        return;
      }
      dom.importDialog.close();
      showMessage("Backup imported.");
      onDataImported();
      refreshBackupUi();
    } catch (error) {
      showError(dom.importError, "The backup was not imported. Nothing was changed.");
    } finally {
      importBusy = false;
      dom.importSubmit.disabled = false;
    }
  }
}

/* ---------- Wiring ---------- */

function wire() {
  dom.reminderDismiss.addEventListener("click", () => {
    storage.set("security.backup.lastPromptOn", localISO());
    hideReminder();
  });
  dom.reminderBackup.addEventListener("click", () => {
    hideReminder();
    openExportDialog();
  });

  dom.exportButton.addEventListener("click", openExportDialog);
  dom.importButton.addEventListener("click", onImportClick);

  dom.exportProtect.addEventListener("change", syncExportProtect);
  dom.exportForm.addEventListener("submit", onExportSubmit);
  dom.exportDialog.addEventListener("close", () => {
    dom.exportPassword.value = "";
    dom.exportConfirm.value = "";
    dom.exportError.hidden = true;
  });

  dom.importForm.addEventListener("submit", onImportSubmit);
  dom.importDialog.addEventListener("close", () => {
    importMode = null;
    importText = "";
    importBackup = null;
    dom.importPassword.value = "";
    dom.importError.hidden = true;
    dom.importError.textContent = "";
  });
}
