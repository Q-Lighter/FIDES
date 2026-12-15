/**
 * Builds the web files for Capacitor.
 *
 * The web app at the project root is the single source. This script copies
 * only the files the WebView needs into www/, which Capacitor syncs into the
 * Android project. Nothing in www/ is edited by hand.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = fileURLToPath(new URL("../www", import.meta.url));

const WEB_FILES = ["index.html", "css", "js", "assets"];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const name of WEB_FILES) {
  await cp(new URL(`../${name}`, import.meta.url), new URL(`../www/${name}`, import.meta.url), {
    recursive: true,
  });
}

// Capacitor's JS runtime (official package, single self-contained ESM file).
// The app's native bridge loads it only inside the Android app.
const vendor = new URL("../www/vendor/", import.meta.url);
await mkdir(vendor, { recursive: true });
await cp(
  new URL("../node_modules/@capacitor/core/dist/index.js", import.meta.url),
  new URL("../www/vendor/capacitor-core.js", import.meta.url),
);

console.log(`Built web files in ${out}`);
void root;
