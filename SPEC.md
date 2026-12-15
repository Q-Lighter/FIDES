# FIDES — Spec

FIDES is a personal habit, to-do and reflection app for one user.

## Rules

1. After every completed change, commit to Git with a clear message and push to `main` on GitHub. Show that the local commit matches `origin/main`. If the push fails, stop and tell the user why.
2. Keep these rules and the full spec in `SPEC.md`. Read it before every task. Update it when the user changes something.
3. Build only the stage the user asks for, then stop and tell the user how to test it.
4. Ask the user if anything is unclear. Do not add features the user did not ask for.

## Tech

- Web app in plain HTML, CSS and JavaScript. No framework.
- Later wrapped with Capacitor into an Android APK.
- Works offline. No accounts. No server.
- All data access goes through one storage module (`js/storage.js`). It has a data version number, so it can be swapped later and updates never wipe data.
- Use the phone's local date everywhere. Handle midnight and clock changes.
- Fully responsive on phones and tablets, portrait and landscape.
- Large tap targets. Supports large text. Never relies on colour alone.
- Tests: `npm test` runs the rule tests in `tests/` with Node's built-in test runner. Add `TZ=...` to check other time zones.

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
- Stats are computed from saved data only. The data model stays at version 4.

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

## PIN and Settings

- PIN set on first open (Stage 6). It guards the whole app and locks again when the user leaves. Show a one-time recovery code at setup. The PIN can be changed in Settings.
- Reflexio stays unlocked until the PIN stage.

## Backup

- Export and import a backup of all data. Gentle monthly prompt to back up (Stage 7).

## Reminders (packaging stage only, do not build yet)

- Morning 08:00 and evening 21:00. Both changeable and can be switched off.
- Text is just "Time to check in". The evening one is sent even if everything is done.

## Data model (storage version 4)

One document in `localStorage` under the key `fides.data`:

```js
{
  version: 4,                  // data version number
  createdAt: "ISO date",       // first launch
  settings: { theme: null },   // "light" | "dark"; null = not chosen yet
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
  reflections: {}              // { "YYYY-MM-DD": "note text" }, keyed by the week's Monday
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

Rules of the storage module (`js/storage.js`):

- It is the only code that reads or writes saved data. Screens call `storage.get()`, `storage.set()`, `storage.state()` and `storage.subscribe()`.
- `DATA_VERSION` is the current version. To change the shape, raise it and add one migration step. Migrations run on load, from the stored version up to `DATA_VERSION`.
- Missing fields are filled from defaults on load. Existing values are never overwritten by a default.
- A document from a newer app version is read but not downgraded or rewritten.
- Data that cannot be parsed is copied to `fides.data.unreadable` before defaults are used, so nothing is destroyed.
- If `localStorage` is not available, the module keeps data in memory for the session and warns in the console.

## Stages

- **Stage 1 — app shell (done).** `SPEC.md`, project setup, splash screen with logo, bottom bar with four screens, light/dark toggle in Settings, responsive layout, storage module, GitHub Pages.
- **Stage 2 — to-dos and habits on Today (done).** Add, edit, delete and tick to-dos, with an optional date and an Upcoming list. Add, rename and reorder habits, choose due weekdays, tick today or yesterday. `SPEC.md` data model raised to version 2.
- **Stage 3 — streaks, past weeks, pause and archive (done).** Current and best streak, week arrows, pause one or all habits, archive with restore and permanent delete. Rule tests in `tests/`. Data model raised to version 3.
- **Stage 4 — Reflexio (done).** Daily mood with eight buttons, Monday-start month calendar with past months and a key, Sunday-only weekly note with past notes list. Rule tests in `tests/reflexio.test.js`. Data model raised to version 4.
- **Stage 5 — Stats (done).** This week done out of due and percentage, four-week bar trend with a text version, four-week totals and streaks for each current habit, and the weekly stats line in Reflexio past notes. Rule tests in `tests/stats.test.js`. Data model stays at version 4.
- **Stage 6.** PIN, lock on leave, recovery code, change PIN in Settings.
- **Stage 7.** Backup export and import, monthly backup prompt.
- **Stage 8.** Android packaging with Capacitor: reminders, splash, app icon.
