# FIDES

FIDES is a personal habit, to-do and reflection app. The web app lives at the project root (`index.html`, `css/`, `js/`, `assets/`). This `android` branch wraps it with Capacitor 9, so the web code stays the single source. `main` keeps the browser version unchanged.

## Requirements

- Node.js 24 or newer and npm.
- JDK 21 (JDK 17 or newer works) and Android SDK Platform 37. Android Studio 2026.1.4 or newer is needed to open and build the Android project.

## Scripts

| Command | What it does |
| --- | --- |
| `npm install` | Installs Capacitor packages and the `sharp` image tool. |
| `npm test` | Runs the rule tests in `tests/`. Add `TZ=...` to check other time zones. |
| `npm run build` | Copies the web files and Capacitor core into `www/`. Never edit `www/` by hand. |
| `npm run sync` | Runs the build, then `cap sync android` copies the web files and plugins into `android/`. |
| `npm run android:open` | Syncs, then opens `android/` in Android Studio. |
| `npm run android:debug` | Syncs, then builds `android/app/build/outputs/apk/debug/app-debug.apk` with the Gradle wrapper. |
| `node scripts/make-icons.mjs` | Regenerates the launcher icons, monochrome icon, notification icon and splash images from `assets/logo.svg`. |

Versions: Capacitor core, Android and CLI 9.2.0; App 9.0.2; Local Notifications 9.0.0; Preferences 9.0.2; Filesystem 9.0.0; Share 9.0.2. Android: minSdk 26, compileSdk/targetSdk 37, app ID `com.jamie.fides`.

## Android choices

- **Storage.** The web app still uses `localStorage`. On Android, `js/storage.js` uses Capacitor Preferences (Android SharedPreferences) for one JSON document under `fides.data`. Preferences survives WebView storage cleanup and fits this single small document; SQLite adds complexity without a benefit here. Native data loads once at start (`await storage.ready()`), and writes are queued and flushed on `pagehide`.
- **Reminders.** `js/reminders.js` holds the pure rules: morning 08:00 and evening 21:00, both off by default, exact text "Time to check in", each with its own switch and time. `js/reminders-ui.js` uses `@capacitor/local-notifications`. Changes reschedule immediately. If exact alarms are not allowed, reminders use approximate times and Settings says so, with an "Allow exact times" button. Notification permission is explained and requested only after the user turns a reminder on. If refused, Settings shows a note and "Open phone settings"; the rest of the app still works. Tapping a notification locks FIDES so the PIN is asked. The app also locks when it goes to the background, except while the file picker is open.
- **Reboot.** The Local Notifications plugin adds `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `POST_NOTIFICATIONS` and `SCHEDULE_EXACT_ALARM` to the merged manifest. Its `LocalNotificationRestoreReceiver` listens for `BOOT_COMPLETED`, `LOCKED_BOOT_COMPLETED` and `QUICKBOOT_POWERON`, and reschedules stored repeating notifications (`on`/`every`). The merged debug manifest was checked to confirm the receiver and permissions are present. Reboot restore has not yet been tried on a physical phone. One-shot notifications due while the phone is off are not restored; FIDES does not use those.
- **Backups.** On Android, export uses Capacitor Filesystem to write the file in the cache folder, then Share to open Android's share sheet (save to phone or send to Drive). Cancel leaves the last-backup date unchanged. Import opens Android's document picker through the small `Fides` plugin (`ACTION_OPEN_DOCUMENT`, UTF-8, 10 MB limit). In a browser, download and file input work as before. The first run on a phone shows "Import backup" on the recovery-code screen after PIN setup.
- **Native details.** `SystemBars` uses `insetsHandling: "css"`, so the layout uses `--safe-area-inset-*` with `env()` as a fallback. `MainActivity` sets the WebView `textZoom` to the phone's font scale. The back button closes a dialog, returns to Today from another tab, or minimises FIDES. The light/dark toggle also sets the Android system bar style. Icons are fixed outlines inside Android's safe zone, with a monochrome themed icon; the splash is white with the logo.
- **Secrets.** `.gitignore` excludes keystores (`*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `*.pepk`), signing config files, password files, `local.properties`, APKs/AABs, `www/` and build folders. No keystores, signing files or `local.properties` were found tracked in Git.

## Open in Android Studio

1. Install Node 24+, Android Studio 2026.1.4 or newer, and Android SDK Platform 37 (Android Studio's SDK Manager can install it).
2. In the project folder run `npm install`, then `npm run android:open`. This builds `www/`, syncs the Android project, and opens `android/` in Android Studio.
3. Wait for Gradle sync to finish. If Android Studio asks for an SDK path, let it create `android/local.properties` (ignored by Git). Use JDK 21 or 17 in Settings > Build Tools > Gradle > Gradle JDK.

## Run on your phone

1. On the phone, turn on Developer options (tap Build number 7 times in About phone), then turn on USB debugging.
2. Connect the phone by USB and allow debugging on the phone.
3. Pick the phone in Android Studio's device menu and click Run (the green triangle). Or run `npm run android:debug` and install the APK with `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`.
4. On first launch, create a PIN and save the recovery code. Tap "Import backup" on that screen to bring data from the web version. Turn reminders on in Settings when you want them.

## Build a signed release APK

1. In Android Studio open `Build` > `Generate Signed App Bundle / APK...`, choose `APK`, then `Next`.
2. Choose `Create new...` for a new keystore (or choose an existing one). Save the keystore outside this project folder, for example in your home folder. Keep the password safe; a lost keystore or password means you cannot update the app later.
3. Select the `release` build variant and finish. The APK is written to `android/app/build/outputs/apk/release/app-release.apk`.
4. Never commit the keystore, passwords or signing properties. `.gitignore` already covers them.

`com.jamie.fides` is a valid Android app ID, but it cannot be changed after publishing to Google Play. If "jamie" is not your name or domain, change it now.

## Reminder testing checklist on the phone

1. First run: check that "Import backup" appears after PIN setup and imports a web backup while keeping the new PIN.
2. Quick test: Settings > Reminders. Set Morning to two minutes ahead, turn Morning on, read the explanation, tap "Allow notifications", allow Android's prompt, then send FIDES to the background. A notification with exactly "Time to check in" should arrive. Tap it: FIDES opens and asks for the PIN.
3. Evening: turn Evening on, set it two minutes ahead, finish all habits and to-dos (or leave them), background FIDES. The notification should still arrive at the set time.
4. Change a time while a reminder is on: the "Next reminder" line and the scheduled time should update at once.
5. Turn a reminder off: it should not arrive. Check "Next reminder" shows the other one, or "Reminders are off."
6. Permission refused: deny Android's prompt. The switch stays off and Settings shows the note with "Open phone settings". Turn notifications on in phone settings, return to FIDES, and check the note clears and reminders schedule.
7. Exact vs approximate: Settings shows either "Exact times are on." or "Approximate times are on..." with "Allow exact times". Open phone settings from the button, allow exact alarms for FIDES, return, and check the status changes.
8. Lock: send FIDES to the background, then return. The PIN should be asked. Tap a reminder while FIDES is locked or closed; the PIN should be asked.
9. Reboot: turn a reminder on, set it two minutes ahead, restart the phone, and wait. The reminder should still arrive. If it does not, check battery optimisation and exact alarm settings for FIDES.
10. Layout: try light and dark, rotate the phone, and set the phone's font size to large. Check the status bar, gesture bar and notch areas and the Settings controls.
