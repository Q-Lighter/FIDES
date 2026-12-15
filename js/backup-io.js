/**
 * File saving and opening for backups.
 *
 * This is the only module that touches files. When FIDES is packaged for
 * Android, only this module needs to change.
 */

/** Saves text as a file download in the browser. */
export function saveTextFile(filename, text, mime = "application/json") {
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
}

let picking = false;

/** True while the file picker is open, so the app does not lock mid-import. */
export function isFilePickerOpen() {
  return picking;
}

/**
 * Opens the file picker and reads one text file.
 * @returns {Promise<{name: string, text: string}|null>} null when cancelled.
 */
export function openTextFile() {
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
