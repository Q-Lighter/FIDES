/**
 * Runs a Gradle task in android/ on Linux, macOS or Windows.
 * Example: node scripts/gradle.mjs assembleDebug
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const androidDir = fileURLToPath(new URL("../android", import.meta.url));
const wrapper = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error("Give a Gradle task, for example: node scripts/gradle.mjs assembleDebug");
  process.exit(1);
}

const result = spawnSync(wrapper, args, { cwd: androidDir, stdio: "inherit", shell: process.platform === "win32" });
process.exit(result.status === null ? 1 : result.status);
