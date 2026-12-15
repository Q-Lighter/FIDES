/**
 * Reflexio screen: daily mood, month calendar, weekly note and past notes.
 *
 * All saved data goes through the storage module. Dates are local dates:
 * "YYYY-MM-DD" on this phone. The rules live in js/reflexio.js.
 */

import { storage } from "./storage.js";
import {
  WEEKDAY_LABELS,
  addDays,
  dayNumber,
  formatLong,
  formatWeekRange,
  localISO,
  startOfWeek,
} from "./dates.js";
import {
  MOODS,
  MOOD_BY_ID,
  addMonths,
  canSetMood,
  canShowDay,
  canWriteNote,
  compareMonths,
  isCurrentMonth,
  isMoodId,
  monthGrid,
  monthLabel,
  monthOf,
  saveNote,
  setMood,
  shiftMonth,
} from "./reflexio.js";
import { weekStats, weekSummary } from "./stats.js";

let today = localISO();
let view = monthOf(today); // month shown in the calendar
let selectedDay = today;
let keyBuilt = false;

const dom = {};

/* ---------- Small helpers ---------- */

const ICON_PATHS = {
  left: ["M15 5l-7 7 7 7"],
  right: ["M9 5l7 7-7 7"],
};

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICON_PATHS[name] || []) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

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

function gradient(mood) {
  return `linear-gradient(to bottom, ${mood.from}, ${mood.to})`;
}

/* ---------- Start ---------- */

export function initReflexio() {
  dom.moodGrid = document.getElementById("mood-grid");
  dom.moodHint = document.getElementById("mood-hint");

  dom.monthPrev = document.getElementById("month-prev");
  dom.monthNext = document.getElementById("month-next");
  dom.monthLabel = document.getElementById("month-label");
  dom.monthThis = document.getElementById("month-this");
  dom.calendarGrid = document.getElementById("calendar-grid");
  dom.dayInfo = document.getElementById("day-info");
  dom.moodKey = document.getElementById("mood-key");

  dom.noteRange = document.getElementById("note-range");
  dom.noteOpen = document.getElementById("note-open");
  dom.noteInput = document.getElementById("note-input");
  dom.noteStatus = document.getElementById("note-status");
  dom.noteClosed = document.getElementById("note-closed");

  dom.pastList = document.getElementById("past-notes");
  dom.pastEmpty = document.getElementById("past-notes-empty");

  dom.monthPrev.append(icon("left"));
  dom.monthNext.append(icon("right"));

  wire();
  // Past notes show the week's stats line, so a tick can change them.
  storage.subscribe(renderPastNotes);
  render();
}

/** Called by the app when the clock may have moved to a new day. */
export function refreshReflexio() {
  const now = localISO();
  if (now === today) return;

  const wasOnCurrentMonth = isCurrentMonth(view, today);
  today = now;
  if (wasOnCurrentMonth) {
    view = monthOf(today);
    selectedDay = today;
  }
  render();
}

/** Re-renders after imported data replaced the saved document. */
export function reloadReflexio() {
  today = localISO();
  view = monthOf(today);
  selectedDay = today;
  render();
}

/* ---------- Events ---------- */

function wire() {
  dom.moodGrid.addEventListener("click", onMoodClick);
  dom.calendarGrid.addEventListener("click", onCalendarClick);
  dom.monthPrev.addEventListener("click", () => moveMonth(-1));
  dom.monthNext.addEventListener("click", () => moveMonth(1));
  dom.monthThis.addEventListener("click", () => {
    view = monthOf(today);
    selectedDay = today;
    renderCalendar();
  });
  dom.noteInput.addEventListener("input", onNoteInput);
}

function onMoodClick(event) {
  const button = event.target.closest("[data-mood]");
  if (!button) return;
  const moodId = button.dataset.mood;
  if (!isMoodId(moodId) || !canSetMood(today, today)) return;

  storage.set("moods", setMood(storage.get("moods", {}), today, moodId, today));
  renderMoods();
  renderCalendar();

  const nextButton = dom.moodGrid.querySelector(`[data-mood="${moodId}"]`);
  if (nextButton) nextButton.focus();
}

function onCalendarClick(event) {
  const button = event.target.closest("[data-date]");
  if (!button) return;
  selectedDay = button.dataset.date;
  renderCalendar();
  const nextCell = dom.calendarGrid.querySelector(`[data-date="${selectedDay}"]`);
  if (nextCell) nextCell.focus();
}

function moveMonth(delta) {
  const next = shiftMonth(view, delta, today, startedOn());
  if (next === view) return;
  view = next;
  selectedDay = isCurrentMonth(view, today) ? today : null;
  renderCalendar();
}

function onNoteInput() {
  const weekStart = startOfWeek(today);
  if (!canWriteNote(weekStart, today)) return;
  storage.set(
    "reflections",
    saveNote(storage.get("reflections", {}), weekStart, dom.noteInput.value, today),
  );
  dom.noteStatus.textContent = "Saved. It locks at midnight.";
}

/* ---------- Dates ---------- */

/** The local date the user first opened the app. */
function startedOn() {
  const createdAt = storage.get("createdAt", null);
  const date = createdAt ? new Date(createdAt) : null;
  if (!date || Number.isNaN(date.getTime())) return today;
  const iso = localISO(date);
  return iso <= today ? iso : today;
}

/* ---------- Render: mood buttons ---------- */

function renderMoods() {
  const moods = storage.get("moods", {});
  const currentMood = isMoodId(moods[today]) ? moods[today] : null;

  dom.moodGrid.replaceChildren(
    ...MOODS.map((mood) => {
      const selected = mood.id === currentMood;
      const button = el(
        "button",
        {
          type: "button",
          class: `mood${selected ? " mood--selected" : ""}`,
          "data-mood": mood.id,
          "aria-pressed": String(selected),
        },
        el("span", { class: "mood__name", text: `${selected ? "✓ " : ""}${mood.name}` }),
      );
      button.style.backgroundImage = gradient(mood);
      return button;
    }),
  );

  dom.moodHint.textContent = currentMood
    ? `Today: ${MOOD_BY_ID[currentMood].name}. Tap another mood to change it. You can change it until midnight.`
    : "Tap one mood for today. You can change it until midnight.";
}

/* ---------- Render: month calendar ---------- */

function renderCalendar() {
  const moods = storage.get("moods", {});
  const start = startedOn();
  const startMonth = monthOf(start);
  const current = monthOf(today);

  dom.monthLabel.textContent = monthLabel(view);
  dom.monthPrev.disabled = compareMonths(addMonths(view, -1), startMonth) < 0;
  dom.monthNext.disabled = compareMonths(view, current) >= 0;
  dom.monthThis.hidden = isCurrentMonth(view, today);

  const cells = monthGrid(view.year, view.month).map((iso) => {
    if (!iso || !canShowDay(iso, today, start)) {
      return el("span", { class: "calendar__cell calendar__cell--blank", "aria-hidden": "true" });
    }

    const moodId = moods[iso];
    const mood = isMoodId(moodId) ? MOOD_BY_ID[moodId] : null;
    const classes = ["calendar__cell", "calendar__day"];
    if (mood) classes.push("calendar__day--mood");
    if (iso === today) classes.push("calendar__day--today");
    if (iso === selectedDay) classes.push("calendar__day--selected");

    const parts = [formatLong(iso)];
    parts.push(mood ? `mood ${mood.name}` : "no mood saved");
    if (iso === today) parts.push("today");

    const button = el(
      "button",
      {
        type: "button",
        class: classes.join(" "),
        "data-date": iso,
        "aria-label": parts.join(", "),
        "aria-pressed": String(iso === selectedDay),
        "aria-current": iso === today ? "date" : null,
      },
      el("span", { class: "calendar__num", text: String(dayNumber(iso)) }),
    );
    if (mood) button.style.backgroundImage = gradient(mood);
    return button;
  });
  dom.calendarGrid.replaceChildren(...cells);

  renderDayInfo(moods);
}

function renderDayInfo(moods) {
  dom.dayInfo.replaceChildren();
  if (!selectedDay) {
    dom.dayInfo.append("Tap a day to see its mood.");
    return;
  }

  const moodId = moods[selectedDay];
  const mood = isMoodId(moodId) ? MOOD_BY_ID[moodId] : null;
  const prefix = selectedDay === today ? "Today, " : "";

  if (mood) {
    const swatch = el("span", { class: "dayinfo__swatch", "aria-hidden": "true" });
    swatch.style.backgroundImage = gradient(mood);
    dom.dayInfo.append(swatch);
  }
  dom.dayInfo.append(
    el("span", {
      text: `${prefix}${formatLong(selectedDay)}: ${mood ? mood.name : "No mood saved"}`,
    }),
  );
}

function renderKey() {
  dom.moodKey.replaceChildren(
    ...MOODS.map((mood) => {
      const swatch = el("span", { class: "moodkey__swatch", "aria-hidden": "true" });
      swatch.style.backgroundImage = gradient(mood);
      return el("li", { class: "moodkey__item" }, swatch, el("span", { text: mood.name }));
    }),
  );
}

/* ---------- Render: weekly note ---------- */

function renderNote() {
  const weekStart = startOfWeek(today);
  const sunday = addDays(weekStart, 6);
  const notes = storage.get("reflections", {});
  const editable = canWriteNote(weekStart, today);

  dom.noteRange.textContent = `Week of ${formatWeekRange(weekStart)}`;
  dom.noteOpen.hidden = !editable;
  dom.noteClosed.hidden = editable;

  if (editable) {
    const text = typeof notes[weekStart] === "string" ? notes[weekStart] : "";
    if (dom.noteInput.value !== text) dom.noteInput.value = text;
    dom.noteStatus.textContent = "Saves as you type. It locks at midnight.";
  } else {
    dom.noteClosed.textContent = `The note for this week opens on ${formatLong(sunday)}.`;
  }
}

/* ---------- Render: past notes ---------- */

function renderPastNotes() {
  const notes = storage.get("reflections", {});
  const habits = storage.get("habits", []);
  const now = localISO();
  const currentWeek = startOfWeek(now);
  const weeks = Object.keys(notes)
    .filter((key) => key < currentWeek && typeof notes[key] === "string" && notes[key].trim() !== "")
    .sort((a, b) => b.localeCompare(a));

  dom.pastList.hidden = weeks.length === 0;
  dom.pastEmpty.hidden = weeks.length > 0;
  dom.pastList.replaceChildren(
    ...weeks.map((week) =>
      el(
        "article",
        { class: "note-item" },
        el("h3", { class: "note-item__week", text: formatWeekRange(week) }),
        el("p", {
          class: "note-item__stats",
          text: weekSummary(weekStats(habits, week, now)),
        }),
        el("p", { class: "note-item__text", text: notes[week] }),
      ),
    ),
  );
}

/* ---------- Render ---------- */

function render() {
  if (!keyBuilt) {
    renderKey();
    keyBuilt = true;
  }
  renderMoods();
  renderCalendar();
  renderNote();
  renderPastNotes();
}
