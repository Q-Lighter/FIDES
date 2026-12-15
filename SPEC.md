# FIDES — Spec

FIDES is a personal habit, to-do and reflection app for one user.

## Rules

1. After every completed change, commit to Git with a clear message and push to `main` on GitHub. Show that the local commit matches `origin/main`. If the push fails, stop and tell the user why. Stage 7 exception: the Android work is on branch `android`; commit and push to `android`, and do not merge into `main` until the user says so. `main` stays at tag `web-version-final`.
2. Keep these rules and the full spec in `SPEC.md`. Read it before every task. Update it when the user changes something.
3. Build only the stage the user asks for, then stop and tell the user how to test it.
4. Ask the user if anything is unclear. Do not add features the user did not ask for.

## Tech

- Web app in plain HTML, CSS and JavaScript. No framework.
- Wrapped with Capacitor 9 into an Android app on the `android` branch. The web code stays the single source.
- Works offline. No accounts. No server.
- All data access goes through one storage module (`js/storage.js`). It has a data version number, so it can be swapped later and updates never wipe data. In a browser it uses `localStorage`; on Android it uses Capacitor Preferences behind the same module.
- Use the phone's local date everywhere. Handle midnight and clock changes.
- Fully responsive on phones and tablets, portrait and landscape.
- Large tap targets. Supports large text. Never relies on colour alone.
- Tests: `npm test` runs the rule tests in `tests/` with Node's built-in test runner (including Web Crypto tests). Add `TZ=...` to check other time zones.

## Design

- Simple and minimal. Accent colour `#D8451A`.
- Light/dark toggle. Follows the phone on first launch, then remembers the user's choice.
- Logo: black Times New Roman F inside a thin black circle on white. Drawn as a fixed SVG shape, so it looks the same on every device.
- Splash screen with the logo and the name FIDES, then the Today screen.
- Bottom bar: Today, Stats, Reflexio, Settings.

## Today

- To-dos: add, edit, delete, tick. Optional future date. Unfinished ones carry over. Finished ones clear the next day.
- Habits: maximum 10 current. Add, rename, reorder. Choose which weekdays each is due.
- Monday to Sunday view with an arrow to each earlier week and a "Back to this week" button. Past weeks are read only, except yesterday. Days not due are faded and cannot be tapped. The user can tick today or yesterday, and tap again to undo.
- On Monday, yesterday is in last week. The week arrow reaches it.
- Days before a habit was added are never shown as missed.
- A new habit counts from the day it is added. Changing its days applies from today only.
- Show the current and best streak on each habit. Streaks are worked out from the saved dates and ticks, count due days only, and break only once the chance to tick yesterday has passed.
- Pause one habit or all habits (holiday or illness). Pause start and end dates are saved. Paused days look different, cannot be ticked, and do not count for or against a streak.
- Remove a habit to the Archive after confirming, with its current and best streak and the date it was removed. Restore it (current streak starts again at 0, the best is kept, archived days are saved as a pause) or delete it for good after confirming. At 10 current habits a restore is explained and refused. Archived habits do not count towards the 10.

## Stats

- Numbers only. Show bad weeks plainly: never hide, soften or smooth them, and add no praise or telling-off messages.
- This week: the current Monday to Sunday week as "X of Y done" plus the percentage. Y is the habit days due so far this week, up to today, not the full week's total. Paused days and days before a habit was added do not count towards X or Y. A week with nothing due shows "Nothing due", not 0%.
- Four-week trend: simple CSS bars for this week and the three before it, oldest on the left, with the percentage and the week's start date on each. The current week is highlighted and marked "This week". A week with nothing due says "Nothing due". A text version (for example "Week of 7 Dec: 78%") is shown for accessibility. No chart library.
- Each current habit: due days done in the last four weeks out of due, with a thin progress bar, the current streak and the best streak. Paused habits show a "Paused" badge and dashed border. Archived habits do not appear.
- Weekly line: the weekly "X of Y, percent" figure (or "Nothing due") is shown in Reflexio's "Past notes" list for each note, worked out from the current habits.
- Stats are computed from saved data only.

## Reflexio

- Top of the screen: "How are you?" with eight buttons. Each button shows its name as text on its gradient, so it never relies on colour alone.
- Daily mood, one per day, saved by local date. Today can be changed until midnight. Past days are locked. Missed days stay blank.
- Month calendar starting on Monday. Each day with a mood is filled with that mood's gradient (top to bottom) and has a thin outline, so Numb is visible in dark mode. Days before the user started using the app stay blank, and so do future days.
- Arrows move back through past months. There are no future months, and a "Back to this month" button returns to this month. Months before the start month are not shown.
- Tapping a day shows the mood's name and date (or "No mood saved"). A key of all eight moods sits below the calendar.
- Weekly note for each Monday to Sunday week, saved by the week's Monday. It can be written or edited on that week's Sunday only and locks at midnight. A missed week stays blank.
- On Sundays a plain text box saves as the user types. No pop-ups or prompts. On other days a clear message says the note opens on Sunday.
- "Past notes" list, newest first, read only. Each note shows its week's date range and the weekly stats line ("X of Y, percent" or "Nothing due").

| Mood | Gradient |
| --- | --- |
| Great | `#D8451A` to `#931827` |
| Good | `#F98A35` to `#D2520F` |
| Alright | `#FCC06E` to `#E8862B` |
| Fine | `#9A9A9E` to `#66666C` |
| Anxious | `#1B8C9C` to `#0C5878` |
| Stressed | `#0E628A` to `#08396A` |
| Lost | `#0A3A66` to `#041D42` |
| Numb | `#061B36` to `#01060E` |

- Weekly reflection note: written on Sunday only, locks at midnight. Past notes can be read. A missed week stays blank.

## PIN and recovery

- PIN set on first open, before anything else: 4 to 6 digits, entered again to confirm. After that the PIN guards the whole app, including the splash screen going to Today. Nothing is shown until it is entered.
- The app locks again when it is left, sent to the background, or closed.
- The PIN is never saved. Only a salted PBKDF2 hash is saved, made with the browser's built-in Web Crypto.
- After 5 wrong tries in a row, the user must wait. The wait grows each time: 30 seconds, 60, 120, 240, 480, then 900 seconds. A plain, calm message shows the wait. The wait is saved, so closing the app does not skip it.
- The PIN can be changed in Settings after entering the current PIN.
- After the PIN is created, a one-time recovery code is shown with a clear "I've saved it" button before continuing. Only a salted hash of the code is saved. The code is never shown again.
- Entering the recovery code on the lock screen lets the user set a new PIN. A new recovery code is then shown once.
- If both are lost, "Reset app" on the lock screen erases all data. It needs two confirmations and says a backup can be restored afterwards.
- Settings has an honest note: "This PIN keeps casual snoopers out, but data isn't encrypted on the device."

## Backup

- Settings has "Export backup": one JSON file with habits, ticks, pauses, archive, to-dos, moods, notes and settings, plus the data version and export date. Never the PIN or recovery code hashes.
- Export offers password protection with Web Crypto: PBKDF2 (SHA-256) key and AES-GCM encryption. Plain words explain that an unprotected file can be read by anyone who has it, and that a forgotten password cannot be recovered.
- "Import backup" checks the file and version, asks for the password if protected, shows a summary (counts and date range) and confirms before replacing current data. Anything wrong changes nothing and says why. Older backup versions are migrated. The device PIN, recovery hash and backup dates stay as they are.
- All file saving and opening is in one small module (`js/backup-io.js`).
- Gentle monthly prompt: if there has never been a backup, or the last one was over 30 days ago, a dismissible reminder shows on Today at most once a day. Settings shows the date of the last backup.
- Reflexio stays unlocked until the PIN stage is done.

## Reminders

- Two repeating daily local notifications: morning 08:00 and evening 21:00. Each has its own on/off switch and time in Settings. Both start off.
- The notification text for both is exactly "Time to check in". The evening one is sent even if everything is done.
- Changing a time or switch takes effect immediately by cancelling and rescheduling both reminder ids (1001 morning, 1002 evening). Settings shows the next reminder time, for example "Next reminder: today at 21:00".
- Android 13 and above: permission is requested at a calm moment, only after the user turns a reminder on and reads a short explanation. "Not now" leaves the reminder off. If permission is refused, Settings shows a clear note and an "Open phone settings" button; the rest of the app still works.
- FIDES asks for exact alarms when available. If the exact-alarm permission is not granted or is declined, reminders use approximate times and Settings says "Approximate times are on. Android can send reminders a few minutes late." with an "Allow exact times" button. When exact is granted, Settings says "Exact times are on."
- Tapping a notification opens FIDES and locks it, so the PIN is asked as normal.
- On start, unlock, app resume and backup import, the app checks permission and exact-alarm status, then reschedules the reminders from saved settings.
- Reboot: the Local Notifications plugin's `LocalNotificationRestoreReceiver` listens for `BOOT_COMPLETED`, `LOCKED_BOOT_COMPLETED` and `QUICKBOOT_POWERON` and reschedules stored repeating notifications. The merged manifest includes `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `POST_NOTIFICATIONS` and `SCHEDULE_EXACT_ALARM`. One-shot notifications due while the phone is off are dropped by the plugin; FIDES only uses repeating daily reminders. This was checked in the plugin source and merged manifest, not yet on a physical phone.
- In a browser, reminder controls are shown disabled with a note that reminders run only in the Android app.

## Data model (storage version 6)

One document in `localStorage` under the key `fides.data`:

```js
{
  version: 6,                  // data version number
  createdAt: "ISO date",       // first launch
  settings: {
    theme: null,               // "light" | "dark"; null = not chosen yet
    reminders: {               // both start off; times are 24-hour local time "HH:MM"
      morning: { enabled: false, time: "08:00" },
      evening: { enabled: false, time: "21:00" }
    }
  },
  todos: [
    { id, title, dueDate, doneOn, createdAt }
  ],
  habits: [
    {
      id, name, createdAt,
      dueDays: [ { since, days } ],   // weekday history, oldest first
      ticks: { "YYYY-MM-DD": true },
      pauses: [ { start, end } ],     // end null = still paused
      streakStart,                    // day the streaks count from
      bestFloor                       // best streak kept from before an archive
    }
  ],
  habitsArchive: [ { ...habit, removedAt, currentStreak, bestStreak } ],
  moods: {},                   // { "YYYY-MM-DD": "great" | "good" | "alright" | "fine" | "anxious" | "stressed" | "lost" | "numb" }
  reflections: {},             // { "YYYY-MM-DD": "note text" }, keyed by the week's Monday
  security: {                  // never exported in a backup
    pin: null,                 // { salt, hash, iterations } or null; PBKDF2 hash, never the PIN
    recovery: null,            // { salt, hash, iterations } or null; PBKDF2 hash of the code
    guard: { fails: 0, waits: 0, lockedUntil: 0 },  // wrong-PIN wait
    backup: { lastAt: null, lastPromptOn: null }    // last export ISO time; last reminder local date
  }
}
```

- All dates are local dates on the phone: `"YYYY-MM-DD"`.
- `todo.dueDate` is the day it appears on Today, or `null` for any day. `todo.doneOn` is the day it was ticked, or `null`. A finished to-do is hidden from the next day on.
- `habit.createdAt` is the local date the habit was added. A new habit counts from that day.
- `habit.dueDays` is a history, oldest first. Each entry says from which date (`since`) which weekdays are due (1 = Monday … 7 = Sunday). A change adds an entry with today as `since` and keeps every older entry, so past days keep the days they had.
- `habit.ticks` holds one key per ticked local date.
- `habit.pauses` holds one entry per pause. `end` is `null` while the habit is paused. Resuming ends the pause on the day before, so today is active again.
- `habit.streakStart` is the day the current streak counts from. It is the creation day, or the day a habit was restored. `habit.bestFloor` keeps the best streak from before an archive.
- An archive entry keeps everything the habit had, plus `removedAt`, `currentStreak` and `bestStreak`. A restore turns every archived day into a pause, so that time is not missed.
- `moods` holds one mood id per local date. Only today's date can be set. Unknown moods and dates before or after today are ignored on load.
- `reflections` holds one note per week, keyed by the week's Monday local date. Only Sunday of that week can write it. Empty notes are removed.
- `security.pin` and `security.recovery` hold salted PBKDF2 hash records, or `null` before setup. The PIN and recovery code are never saved.
- `security.guard` counts wrong tries (`fails`), waits already given (`waits`) and the end of the current wait in milliseconds (`lockedUntil`). A correct PIN clears it.
- `security.backup.lastAt` is the ISO time of the last export. `lastPromptOn` is the local date the reminder last showed, so it shows at most once a day.
- Importing a backup replaces only the data fields. The device's `security` section stays unchanged.

Rules of the storage module (`js/storage.js`):

- It is the only code that reads or writes saved data. Screens call `storage.get()`, `storage.set()`, `storage.state()` and `storage.subscribe()`.
- `DATA_VERSION` is the current version. To change the shape, raise it and add one migration step. Migrations run on load, from the stored version up to `DATA_VERSION`.
- Missing fields are filled from defaults on load. Existing values are never overwritten by a default. Version 6 migration adds `settings.reminders` with both reminders off and the default times.
- On Android the same document is stored with Capacitor Preferences under `fides.data`. Native loading is asynchronous (`await storage.ready()` before first render); writes update memory at once, queue `Preferences.set`, and flush on `pagehide`. In a browser `localStorage` is used as before.
- A document from a newer app version is read but not downgraded or rewritten.
- Data that cannot be parsed is copied to `fides.data.unreadable` before defaults are used, so nothing is destroyed.
- If neither native storage nor `localStorage` is available, the module keeps data in memory for the session and warns in the console.

## Android packaging

- App name FIDES, app ID `com.jamie.fides` (valid reverse-domain form; cannot change after Play Store publishing).
- Capacitor 9.2.0 with `@capacitor/android` 9.2.0, `@capacitor/app` 9.0.2, `@capacitor/local-notifications` 9.0.0, `@capacitor/preferences` 9.0.2, `@capacitor/filesystem` 9.0.0, `@capacitor/share` 9.0.2. Android minSdk 26, compile/target SDK 37. Requires Node 24+ and JDK 17+ (built with JDK 21).
- Build scripts: `npm run build` copies web files and Capacitor core into `www/`; `npm run sync` runs the build and `cap sync android`; `npm run android:open` syncs and opens Android Studio; `npm run android:debug` syncs and runs the Gradle wrapper's `assembleDebug`. `www/`, `node_modules/`, copied Android web assets and build folders are ignored.
- Icons and splash: adaptive launcher icon (white background, black F outline inside a thin black circle, inside the 66dp safe zone), legacy square and round icons, monochrome vector icon for themed icons, white notification icon, and white splash images with the logo. All generated from the fixed outline path in `assets/logo.svg` by `scripts/make-icons.mjs`.
- Storage: Capacitor Preferences (SharedPreferences), which survives WebView storage cleanup and fits one small JSON document; SQLite would be overkill. No encryption (same honest note as the web version).
- Backups on Android: export writes the JSON to the cache folder with Filesystem and opens Android's share sheet with Share (save to phone, Drive, etc.). A cancelled share returns false, shows "Export cancelled. Nothing was saved." and does not update the last backup date. Import opens Android's document picker through the small `Fides` plugin (`ACTION_OPEN_DOCUMENT`, UTF-8, 10 MB limit); the app does not lock while the picker is open. Browsers keep the download and file input behaviour.
- First run on Android: after PIN setup, the recovery-code screen shows "Import backup" so web-version data can be brought across. The PIN stays the same after import.
- Android details: `SystemBars` uses `insetsHandling: "css"` and `--safe-area-inset-*` (with `env()` fallback) so screens, lock screen, sheets and the tab bar clear the status bar, gesture bar and notches. The back button closes an open dialog first, then returns to Today, then minimises the app; on the lock screen it minimises. The app locks on background via the App plugin's `appStateChange` (inactive) and the existing visibility/pagehide handlers, except while a file picker is open. The light/dark toggle also updates the Android system bar style. `MainActivity` sets the WebView `textZoom` to the phone's font scale, and CSS caps very large controls so tabs and Settings do not overflow at 200% text.
- Keystores, passwords, signing files, `local.properties`, APKs and AABs are in `.gitignore`. No such files were found tracked in Git.
- Tests: `tests/reminders.test.js` covers defaults, exact text, time validation, next reminder, notification payloads for exact/approximate, and the version 5 to 6 migration. Existing tests updated for data version 6. 55 tests pass in Node.
- `README.md` explains the scripts, storage and reminder choices, Android Studio opening, running on a phone, signing a release APK, and the on-phone reminder checklist.

## Stages

- **Stage 1 — app shell (done).** `SPEC.md`, project setup, splash screen with logo, bottom bar with four screens, light/dark toggle in Settings, responsive layout, storage module, GitHub Pages.
- **Stage 2 — to-dos and habits on Today (done).** Add, edit, delete and tick to-dos, with an optional date and an Upcoming list. Add, rename and reorder habits, choose due weekdays, tick today or yesterday. `SPEC.md` data model raised to version 2.
- **Stage 3 — streaks, past weeks, pause and archive (done).** Current and best streak, week arrows, pause one or all habits, archive with restore and permanent delete. Rule tests in `tests/`. Data model raised to version 3.
- **Stage 4 — Reflexio (done).** Daily mood with eight buttons, Monday-start month calendar with past months and a key, Sunday-only weekly note with past notes list. Rule tests in `tests/reflexio.test.js`. Data model raised to version 4.
- **Stage 5 — Stats (done).** This week done out of due and percentage, four-week bar trend with a text version, four-week totals and streaks for each current habit, and the weekly stats line in Reflexio past notes. Rule tests in `tests/stats.test.js`. Data model stays at version 4.
- **Stage 6 — PIN lock, recovery code and backups (done).** First-open PIN setup, PIN lock on leave and close, wrong-PIN wait, one-time recovery code, reset with two confirmations, Change PIN in Settings, backup export and import (plain and password-protected), monthly backup reminder on Today. Rule tests in `tests/security.test.js` and `tests/backup.test.js`. Data model raised to version 5.
- **Stage 7 — Android packaging with Capacitor (done on branch `android`, not merged to `main`).** Capacitor 9 project, app ID `com.jamie.fides`, adaptive/monochrome/legacy icons and white splash, Local Notifications reminders with permission and exact/approximate handling, Preferences storage, native backup share and file picker, first-run Import backup, safe areas, back button, background lock, large text handling, debug APK build, README with phone checklist and Android Studio instructions. Data model raised to version 6. Existing web version stays unchanged on `main` at tag `web-version-final`.
