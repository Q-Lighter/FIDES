/**
 * PIN lock, first-time PIN setup, recovery code, reset and Change PIN.
 *
 * The app stays hidden until the PIN is accepted. The PIN and recovery code
 * are never saved; only salted hashes through js/pin.js and js/crypto.js.
 */

import { storage } from "./storage.js";
import { isNativePlatform } from "./native.js";
import {
  afterWrongAttempt,
  freshGuard,
  generateRecoveryCode,
  makePinRecord,
  makeRecoveryRecord,
  normalizeGuard,
  pinProblem,
  verifyPin,
  verifyRecovery,
  waitMessage,
  waitRemaining,
} from "./pin.js";

const LOCK_VIEWS = [
  "setup-form",
  "unlock-form",
  "recovery-form",
  "resetpin-form",
  "code-view",
  "reset-step1",
  "reset-step2",
];

const dom = {};
let unlocked = false;
let onUnlocked = null;
let onImportBackup = null;
let waitTimer = null;
let busy = false;
let pinBusy = false;
let resetReturn = "unlock-form";

/* ---------- Start ---------- */

export function initLock(options = {}) {
  onUnlocked = typeof options.onUnlocked === "function" ? options.onUnlocked : () => {};
  onImportBackup =
    typeof options.onImportBackup === "function" ? options.onImportBackup : () => {};

  dom.screen = document.getElementById("lock-screen");
  dom.app = document.getElementById("app");
  dom.notice = document.getElementById("lock-notice");

  dom.setupForm = document.getElementById("setup-form");
  dom.setupTitle = document.getElementById("setup-title");
  dom.setupText = document.getElementById("setup-text");
  dom.setupPin = document.getElementById("setup-pin");
  dom.setupConfirm = document.getElementById("setup-pin-confirm");
  dom.setupError = document.getElementById("setup-error");
  dom.setupSubmit = document.getElementById("setup-submit");

  dom.unlockForm = document.getElementById("unlock-form");
  dom.unlockPin = document.getElementById("unlock-pin");
  dom.unlockError = document.getElementById("unlock-error");
  dom.unlockWait = document.getElementById("unlock-wait");
  dom.unlockSubmit = document.getElementById("unlock-submit");
  dom.forgotPin = document.getElementById("forgot-pin");
  dom.unlockReset = document.getElementById("unlock-reset");

  dom.recoveryForm = document.getElementById("recovery-form");
  dom.recoveryCode = document.getElementById("recovery-code");
  dom.recoveryError = document.getElementById("recovery-error");
  dom.recoveryWait = document.getElementById("recovery-wait");
  dom.recoverySubmit = document.getElementById("recovery-submit");
  dom.recoveryBack = document.getElementById("recovery-back");
  dom.recoveryReset = document.getElementById("recovery-reset");

  dom.resetpinForm = document.getElementById("resetpin-form");
  dom.resetpinPin = document.getElementById("resetpin-pin");
  dom.resetpinConfirm = document.getElementById("resetpin-confirm");
  dom.resetpinError = document.getElementById("resetpin-error");
  dom.resetpinSubmit = document.getElementById("resetpin-submit");

  dom.codeView = document.getElementById("code-view");
  dom.codeTitle = document.getElementById("code-title");
  dom.codeShow = document.getElementById("recovery-code-show");
  dom.codeSaved = document.getElementById("code-saved");
  dom.codeImport = document.getElementById("code-import");

  dom.resetStep1 = document.getElementById("reset-step1");
  dom.resetStep2 = document.getElementById("reset-step2");
  dom.resetCancel1 = document.getElementById("reset-cancel1");
  dom.resetContinue = document.getElementById("reset-continue");
  dom.resetCancel2 = document.getElementById("reset-cancel2");
  dom.resetConfirm = document.getElementById("reset-confirm");

  dom.changePin = document.getElementById("change-pin");
  dom.pinDialog = document.getElementById("pin-dialog");
  dom.pinForm = document.getElementById("pin-form");
  dom.pinCurrent = document.getElementById("pin-current");
  dom.pinNew = document.getElementById("pin-new");
  dom.pinNewConfirm = document.getElementById("pin-new-confirm");
  dom.pinError = document.getElementById("pin-form-error");
  dom.pinSave = document.getElementById("pin-save");
  dom.pinMessage = document.getElementById("pin-message");

  dom.screen.hidden = true;
  dom.app.hidden = true;
  wire();
}

/** Called after the splash screen has gone. Shows setup or the PIN lock. */
export function beginLockFlow() {
  dom.notice.hidden = true;
  dom.notice.textContent = "";
  dom.setupPin.value = "";
  dom.setupConfirm.value = "";
  dom.setupError.hidden = true;
  dom.unlockPin.value = "";
  dom.unlockError.hidden = true;
  dom.screen.hidden = false;
  dom.app.hidden = true;

  const security = storage.get("security", {});
  if (security.pin) {
    showView("unlock-form");
  } else {
    prepareSetup();
  }
}

/** Locks the app and hides everything until the PIN is entered. */
export function lockNow() {
  if (!unlocked) return;
  unlocked = false;
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  dom.app.hidden = true;
  dom.screen.hidden = false;
  dom.notice.hidden = true;
  dom.unlockPin.value = "";
  dom.unlockError.hidden = true;
  showView("unlock-form");
}

export function isUnlocked() {
  return unlocked;
}

/* ---------- Views ---------- */

function showView(name) {
  for (const id of LOCK_VIEWS) {
    const node = document.getElementById(id);
    if (node) node.hidden = id !== name;
  }
  refreshWait();

  const focusTarget = {
    "setup-form": dom.setupPin,
    "unlock-form": dom.unlockPin,
    "recovery-form": dom.recoveryCode,
    "resetpin-form": dom.resetpinPin,
  }[name];
  if (focusTarget) window.setTimeout(() => focusTarget.focus(), 0);
}

function prepareSetup() {
  let notice = "";
  try {
    notice = window.sessionStorage.getItem("fides.resetNotice") || "";
    window.sessionStorage.removeItem("fides.resetNotice");
  } catch (error) {
    notice = "";
  }

  dom.setupTitle.textContent = "Create a PIN";
  dom.setupText.textContent = "Choose 4 to 6 digits. You will enter it each time you open FIDES.";
  dom.setupPin.value = "";
  dom.setupConfirm.value = "";
  dom.setupError.hidden = true;

  if (notice) {
    dom.notice.textContent =
      "All data on this device is erased. After you create a PIN, you can restore from a backup file in Settings.";
    dom.notice.hidden = false;
  }
  showView("setup-form");
}

function showError(node, message) {
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
}

function clearSensitiveFields() {
  dom.unlockPin.value = "";
  dom.recoveryCode.value = "";
  dom.setupPin.value = "";
  dom.setupConfirm.value = "";
  dom.resetpinPin.value = "";
  dom.resetpinConfirm.value = "";
  dom.codeShow.textContent = "";
  if (dom.codeImport) dom.codeImport.hidden = true;
  dom.pinCurrent.value = "";
  dom.pinNew.value = "";
  dom.pinNewConfirm.value = "";
}

function unlockApp() {
  unlocked = true;
  clearSensitiveFields();
  dom.screen.hidden = true;
  dom.app.hidden = false;
  refreshWait();
  if (onUnlocked) onUnlocked();
}

/* ---------- Wrong PIN wait ---------- */

function readGuard() {
  return normalizeGuard(storage.get("security.guard", freshGuard()));
}

function saveGuard(guard) {
  storage.set("security.guard", normalizeGuard(guard));
}

function remainingWait() {
  return waitRemaining(readGuard(), Date.now());
}

function registerWrong() {
  const next = afterWrongAttempt(readGuard(), Date.now());
  saveGuard(next);
  refreshWait();
  return waitRemaining(next, Date.now()) > 0;
}

function refreshWait() {
  const ms = remainingWait();
  const waiting = ms > 0;
  const waitText = waiting ? `Please wait. Too many wrong tries. ${waitMessage(ms)}` : "";

  if (dom.unlockPin) dom.unlockPin.disabled = waiting;
  if (dom.unlockSubmit) dom.unlockSubmit.disabled = waiting || busy;
  if (dom.unlockWait) {
    dom.unlockWait.textContent = waitText;
    dom.unlockWait.hidden = !waiting;
  }

  if (dom.recoveryCode) dom.recoveryCode.disabled = waiting;
  if (dom.recoverySubmit) dom.recoverySubmit.disabled = waiting || busy;
  if (dom.recoveryWait) {
    dom.recoveryWait.textContent = waitText;
    dom.recoveryWait.hidden = !waiting;
  }
  if (dom.forgotPin) dom.forgotPin.disabled = waiting;

  if (waiting && !waitTimer) {
    waitTimer = window.setInterval(refreshWait, 500);
  }
  if (!waiting && waitTimer) {
    window.clearInterval(waitTimer);
    waitTimer = null;
  }
}

/* ---------- Setup: first PIN and recovery code ---------- */

async function onSetupSubmit(event) {
  event.preventDefault();
  if (busy) return;
  dom.setupError.hidden = true;

  const pin = dom.setupPin.value;
  const confirm = dom.setupConfirm.value;
  const problem = pinProblem(pin);
  if (problem) {
    showError(dom.setupError, problem);
    dom.setupPin.focus();
    return;
  }
  if (pin !== confirm) {
    showError(dom.setupError, "The two PINs do not match.");
    dom.setupConfirm.value = "";
    dom.setupConfirm.focus();
    return;
  }

  busy = true;
  dom.setupSubmit.disabled = true;
  try {
    const pinRecord = await makePinRecord(pin);
    const code = generateRecoveryCode();
    const recoveryRecord = await makeRecoveryRecord(code);
    const security = storage.get("security", {});
    storage.set("security", {
      ...security,
      pin: pinRecord,
      recovery: recoveryRecord,
      guard: freshGuard(),
    });

    dom.setupPin.value = "";
    dom.setupConfirm.value = "";
    dom.codeTitle.textContent = "Your recovery code";
    dom.codeShow.textContent = code;
    // On the phone's first run, offer to bring in a backup from the web app.
    if (dom.codeImport) dom.codeImport.hidden = !isNativePlatform();
    showView("code-view");
  } catch (error) {
    showError(dom.setupError, "The PIN could not be saved. Try again.");
  } finally {
    busy = false;
    dom.setupSubmit.disabled = false;
  }
}

/* ---------- Unlock ---------- */

async function onUnlockSubmit(event) {
  event.preventDefault();
  if (busy) return;
  dom.unlockError.hidden = true;

  if (remainingWait() > 0) {
    refreshWait();
    return;
  }

  const pin = dom.unlockPin.value;
  if (!pin) {
    showError(dom.unlockError, "Enter your PIN.");
    dom.unlockPin.focus();
    return;
  }

  busy = true;
  dom.unlockSubmit.disabled = true;
  try {
    const ok = await verifyPin(pin, storage.get("security.pin", null));
    if (ok) {
      saveGuard(freshGuard());
      dom.unlockError.hidden = true;
      unlockApp();
    } else {
      const waiting = registerWrong();
      dom.unlockPin.value = "";
      if (!waiting) {
        showError(dom.unlockError, "That PIN is wrong.");
        dom.unlockPin.focus();
      }
    }
  } catch (error) {
    showError(dom.unlockError, "The PIN could not be checked. Try again.");
  } finally {
    busy = false;
    refreshWait();
  }
}

/* ---------- Recovery code ---------- */

async function onRecoverySubmit(event) {
  event.preventDefault();
  if (busy) return;
  dom.recoveryError.hidden = true;

  if (remainingWait() > 0) {
    refreshWait();
    return;
  }

  const code = dom.recoveryCode.value;
  if (!code.trim()) {
    showError(dom.recoveryError, "Enter the recovery code.");
    dom.recoveryCode.focus();
    return;
  }

  busy = true;
  dom.recoverySubmit.disabled = true;
  try {
    const ok = await verifyRecovery(code, storage.get("security.recovery", null));
    if (ok) {
      dom.recoveryError.hidden = true;
      saveGuard(freshGuard());
      dom.resetpinPin.value = "";
      dom.resetpinConfirm.value = "";
      dom.resetpinError.hidden = true;
      showView("resetpin-form");
    } else {
      const waiting = registerWrong();
      if (!waiting) {
        showError(dom.recoveryError, "That code does not match.");
        dom.recoveryCode.focus();
        dom.recoveryCode.select();
      }
    }
  } catch (error) {
    showError(dom.recoveryError, "The code could not be checked. Try again.");
  } finally {
    busy = false;
    refreshWait();
  }
}

async function onResetPinSubmit(event) {
  event.preventDefault();
  if (busy) return;
  dom.resetpinError.hidden = true;

  const pin = dom.resetpinPin.value;
  const confirm = dom.resetpinConfirm.value;
  const problem = pinProblem(pin);
  if (problem) {
    showError(dom.resetpinError, problem);
    dom.resetpinPin.focus();
    return;
  }
  if (pin !== confirm) {
    showError(dom.resetpinError, "The two PINs do not match.");
    dom.resetpinConfirm.value = "";
    dom.resetpinConfirm.focus();
    return;
  }

  busy = true;
  dom.resetpinSubmit.disabled = true;
  try {
    const pinRecord = await makePinRecord(pin);
    const code = generateRecoveryCode();
    const recoveryRecord = await makeRecoveryRecord(code);
    const security = storage.get("security", {});
    storage.set("security", {
      ...security,
      pin: pinRecord,
      recovery: recoveryRecord,
      guard: freshGuard(),
    });

    dom.resetpinPin.value = "";
    dom.resetpinConfirm.value = "";
    dom.codeTitle.textContent = "Your new recovery code";
    dom.codeShow.textContent = code;
    if (dom.codeImport) dom.codeImport.hidden = true;
    showView("code-view");
  } catch (error) {
    showError(dom.resetpinError, "The new PIN could not be saved. Try again.");
  } finally {
    busy = false;
    dom.resetpinSubmit.disabled = false;
  }
}

function onCodeSaved() {
  dom.codeShow.textContent = "";
  if (dom.codeImport) dom.codeImport.hidden = true;
  unlockApp();
}

function onCodeImport() {
  dom.codeShow.textContent = "";
  if (dom.codeImport) dom.codeImport.hidden = true;
  unlockApp();
  onImportBackup();
}

/* ---------- Reset after losing PIN and recovery code ---------- */

function onResetConfirm() {
  storage.resetAll();
  try {
    window.sessionStorage.setItem("fides.resetNotice", "1");
  } catch (error) {
    // The notice is only a help; reset still works without it.
  }
  window.location.reload();
}

/* ---------- Change PIN in Settings ---------- */

async function onChangePinSubmit(event) {
  event.preventDefault();
  if (pinBusy) return;
  dom.pinError.hidden = true;

  const ms = remainingWait();
  if (ms > 0) {
    showError(dom.pinError, `Please wait. Too many wrong tries. ${waitMessage(ms)}`);
    return;
  }

  const current = dom.pinCurrent.value;
  const next = dom.pinNew.value;
  const confirm = dom.pinNewConfirm.value;

  if (!current) {
    showError(dom.pinError, "Enter your current PIN.");
    dom.pinCurrent.focus();
    return;
  }
  const problem = pinProblem(next);
  if (problem) {
    showError(dom.pinError, problem);
    dom.pinNew.focus();
    return;
  }
  if (next !== confirm) {
    showError(dom.pinError, "The two new PINs do not match.");
    dom.pinNewConfirm.value = "";
    dom.pinNewConfirm.focus();
    return;
  }

  pinBusy = true;
  dom.pinSave.disabled = true;
  try {
    const ok = await verifyPin(current, storage.get("security.pin", null));
    if (!ok) {
      const waiting = registerWrong();
      if (!waiting) showError(dom.pinError, "That PIN is wrong.");
      dom.pinCurrent.value = "";
      dom.pinCurrent.focus();
      return;
    }

    saveGuard(freshGuard());
    const record = await makePinRecord(next);
    storage.set("security.pin", record);
    dom.pinDialog.close();
    if (dom.pinMessage) {
      dom.pinMessage.textContent = "PIN changed.";
      dom.pinMessage.hidden = false;
    }
  } catch (error) {
    showError(dom.pinError, "The PIN could not be changed. Try again.");
  } finally {
    pinBusy = false;
    dom.pinSave.disabled = false;
  }
}

/* ---------- Wiring ---------- */

function wire() {
  dom.setupForm.addEventListener("submit", onSetupSubmit);
  dom.unlockForm.addEventListener("submit", onUnlockSubmit);
  dom.recoveryForm.addEventListener("submit", onRecoverySubmit);
  dom.resetpinForm.addEventListener("submit", onResetPinSubmit);
  dom.codeSaved.addEventListener("click", onCodeSaved);
  if (dom.codeImport) dom.codeImport.addEventListener("click", onCodeImport);

  dom.forgotPin.addEventListener("click", () => {
    dom.recoveryCode.value = "";
    dom.recoveryError.hidden = true;
    showView("recovery-form");
  });
  dom.unlockReset.addEventListener("click", () => {
    resetReturn = "unlock-form";
    showView("reset-step1");
  });
  dom.recoveryBack.addEventListener("click", () => {
    dom.unlockPin.value = "";
    dom.unlockError.hidden = true;
    showView("unlock-form");
  });
  dom.recoveryReset.addEventListener("click", () => {
    resetReturn = "recovery-form";
    showView("reset-step1");
  });

  dom.resetCancel1.addEventListener("click", () => showView(resetReturn));
  dom.resetContinue.addEventListener("click", () => showView("reset-step2"));
  dom.resetCancel2.addEventListener("click", () => showView("reset-step1"));
  dom.resetConfirm.addEventListener("click", onResetConfirm);

  dom.changePin.addEventListener("click", () => {
    dom.pinCurrent.value = "";
    dom.pinNew.value = "";
    dom.pinNewConfirm.value = "";
    dom.pinError.hidden = true;
    if (dom.pinMessage) dom.pinMessage.hidden = true;
    dom.pinDialog.showModal();
    dom.pinCurrent.focus();
  });
  dom.pinForm.addEventListener("submit", onChangePinSubmit);
  dom.pinDialog.addEventListener("close", () => {
    dom.pinCurrent.value = "";
    dom.pinNew.value = "";
    dom.pinNewConfirm.value = "";
    dom.pinError.hidden = true;
  });
}
