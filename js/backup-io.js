/**
 * File saving and opening for backups.
 *
 * This is the only module that touches files. In the Android app it uses
 * Capacitor Filesystem to write the backup to the cache folder and Share to
 * open Android's share sheet (Files, Drive and other apps). Import opens
 * Android's file picker. In a browser it uses a normal download and file input.
 */

import { isNativePlatform, loadNativePlugins } from "./native.js";

function isCancelError(error) {
  const text = `${error && error.code ? error.code : ""} ${error && error.message ? error.message : ""}`;
  return /cancel/i.test(text);
}

/**
 * Saves text as a backup file or opens the phone's share sheet.
 * @returns {Promise<boolean>} false when the user cancelled the share sheet.
 */
export async function saveTextFile(filename, text, mime = "application/json") {
  if (isNativePlatform()) {
    const native = await loadNativePlugins();
    if (native) {
      const written = await native.Filesystem.writeFile({
        path: filename,
        data: text,
        directory: "CACHE",
        encoding: "utf8",
      });
      let uri = written && written.uri;
      if (!uri) {
        const located = await native.Filesystem.getUri({ path: filename, directory: "CACHE" });
        uri = located.uri;
      }
      try {
        await native.Share.share({
          title: "FIDES backup",
          dialogTitle: "Save or send backup",
          files: [uri],
        });
      } catch (error) {
        if (isCancelError(error)) return false;
        throw error;
      }
      return true;
    }
  }

  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

let picking = false;

/** True while a file picker is open, so the app does not lock mid-import. */
export function isFilePickerOpen() {
  return picking;
}

/**
 * Opens the file picker and reads one text file.
 * @returns {Promise<{name: string, text: string}|null>} null when cancelled.
 */
export async function openTextFile() {
  if (isNativePlatform()) {
    const native = await loadNativePlugins();
    if (native) {
      picking = true;
      try {
        const picked = await native.Fides.pickBackupFile();
        if (!picked || typeof picked.text !== "string") return null;
        return {
          name: typeof picked.name === "string" && picked.name ? picked.name : "backup.json",
          text: picked.text,
        };
      } catch (error) {
        return { name: "", text: null };
      } finally {
        picking = false;
      }
    }
  }

  return new Promise((resolve) => {
    picking = true;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json,text/plain";
    input.style.display = "none";

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      picking = false;
      input.remove();
      window.removeEventListener("focus", onFocus);
      resolve(value);
    };

    // Some browsers do not fire "cancel" when the picker is closed.
    const onFocus = () => {
      window.setTimeout(() => {
        if (!done && (!input.files || input.files.length === 0)) finish(null);
      }, 800);
    };

    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) {
        finish(null);
        return;
      }
      try {
        finish({ name: file.name, text: await file.text() });
      } catch (error) {
        finish({ name: file.name, text: null });
      }
    });
    input.addEventListener("cancel", () => finish(null));
    window.addEventListener("focus", onFocus);

    document.body.append(input);
    input.click();
  });
}
