/**
 * Today screen: to-dos and habits.
 *
 * All saved data goes through the storage module. Dates are local dates:
 * "YYYY-MM-DD" on this phone.
 */

import { storage } from "./storage.js";
import {
  WEEKDAY_LABELS,
  WEEKDAY_NAMES,
  addDays,
  dayNumber,
  formatLong,
  formatShort,
  localISO,
  startOfWeek,
  weekdayIndex,
} from "./dates.js";

const MAX_HABITS = 10;

let today = localISO();
let editingTodoId = null;
let editingHabitId = null;
let pendingConfirm = null;
let dayInputs = [];

const dom = {};

/* ---------- Small helpers ---------- */

function uid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const ICON_PATHS = {
  check: ["M4.5 12.5l5 5 10-11"],
  trash: ["M4 7h16", "M9.5 7V4.5h5V7", "M6.5 7l1 13h9l1-13", "M10 11v6", "M14 11v6"],
  up: ["M12 19V5", "M6 11l6-6 6 6"],
  down: ["M12 5v14", "M6 13l6 6 6-6"],
  pencil: ["M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17z", "M14 6l3 3"],
};

function icon(name, size = 20) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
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

function showError(node, message) {
  node.textContent = message;
  node.hidden = false;
}

/* ---------- Start ---------- */

export function initToday() {
  dom.date = document.getElementById("today-date");
  dom.todoList = document.getElementById("todo-list");
  dom.todoEmpty = document.getElementById("todo-empty");
  dom.upcoming = document.getElementById("upcoming");
  dom.upcomingList = document.getElementById("upcoming-list");
  dom.addForm = document.getElementById("todo-add-form");
  dom.newTitle = document.getElementById("todo-new-title");
  dom.newDate = document.getElementById("todo-new-date");
  dom.addError = document.getElementById("todo-add-error");

  dom.habitList = document.getElementById("habit-list");
  dom.habitEmpty = document.getElementById("habit-empty");
  dom.habitAdd = document.getElementById("habit-add");
  dom.habitLimit = document.getElementById("habit-limit");

  dom.todoDialog = document.getElementById("todo-dialog");
  dom.todoForm = document.getElementById("todo-form");
  dom.todoDialogTitle = document.getElementById("todo-dialog-title");
  dom.todoTitleInput = document.getElementById("todo-title");
  dom.todoDateInput = document.getElementById("todo-date");
  dom.todoFormError = document.getElementById("todo-form-error");

  dom.habitDialog = document.getElementById("habit-dialog");
  dom.habitForm = document.getElementById("habit-form");
  dom.habitDialogTitle = document.getElementById("habit-dialog-title");
  dom.habitName = document.getElementById("habit-name");
  dom.habitFormError = document.getElementById("habit-form-error");
  dayInputs = Array.from(document.querySelectorAll("#habit-dialog input[data-day]"));

  dom.confirmDialog = document.getElementById("confirm-dialog");
  dom.confirmForm = document.getElementById("confirm-form");
  dom.confirmTitle = document.getElementById("confirm-title");
  dom.confirmText = document.getElementById("confirm-text");
  dom.confirmSubmit = document.getElementById("confirm-submit");

  wire();
  render();
}

/** Called by the app when the clock may have moved to a new day. */
export function refreshToday() {
  const now = localISO();
  if (now === today) return;
  today = now;
  render();
}

/* ---------- Events ---------- */

function wire() {
  dom.todoList.addEventListener("click", onTodoClick);
  dom.upcomingList.addEventListener("click", onTodoClick);
  dom.addForm.addEventListener("submit", onAddTodo);
  dom.todoForm.addEventListener("submit", onSaveTodo);

  dom.habitList.addEventListener("click", onHabitClick);
  dom.habitAdd.addEventListener("click", () => openHabitDialog(null));
  dom.habitForm.addEventListener("submit", onSaveHabit);

  dom.confirmForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const action = pendingConfirm;
    pendingConfirm = null;
    dom.confirmDialog.close();
    if (action) action();
  });

  document.addEventListener("click", (event) => {
    const closeButton = event.target.closest("[data-close]");
    if (closeButton) closeButton.closest("dialog")?.close();
  });

  dom.todoDialog.addEventListener("close", () => {
    editingTodoId = null;
    dom.todoFormError.hidden = true;
  });

  dom.habitDialog.addEventListener("close", () => {
    editingHabitId = null;
    dom.habitFormError.hidden = true;
  });

  dom.confirmDialog.addEventListener("close", () => {
    pendingConfirm = null;
  });
}

/* ---------- To-dos ---------- */

function todosForDay(iso) {
  return storage
    .get("todos", [])
    .filter((todo) => {
      if (todo.doneOn) return todo.doneOn === iso;
      return !todo.dueDate || todo.dueDate <= iso;
    })
    .sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn)));
}

function upcomingTodos(iso) {
  return storage
    .get("todos", [])
    .filter((todo) => !todo.doneOn && todo.dueDate && todo.dueDate > iso)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
}

function todoRow(todo, { allowTick = true } = {}) {
  const done = Boolean(todo.doneOn);
  const row = el("div", { class: `todo${done ? " todo--done" : ""}` });

  if (allowTick) {
    row.append(
      el(
        "button",
        {
          type: "button",
          class: "todo__tick",
          "data-action": "toggle-todo",
          "data-id": todo.id,
          "aria-pressed": String(done),
          "aria-label": `${done ? "Untick" : "Tick"} ${todo.title}`,
        },
        done ? icon("check", 18) : null,
      ),
    );
  } else {
    row.append(el("span", { class: "todo__dot", "aria-hidden": "true" }));
  }

  row.append(
    el(
      "button",
      {
        type: "button",
        class: "todo__title",
        "data-action": "edit-todo",
        "data-id": todo.id,
        "aria-label": `Edit ${todo.title}`,
      },
      el("span", { class: "todo__text", text: todo.title }),
      todo.dueDate ? el("span", { class: "todo__meta", text: formatShort(todo.dueDate) }) : null,
    ),
    el(
      "button",
      {
        type: "button",
        class: "icon-btn",
        "data-action": "delete-todo",
        "data-id": todo.id,
        "aria-label": `Delete ${todo.title}`,
      },
      icon("trash", 18),
    ),
  );

  return row;
}

function onTodoClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;

  if (action === "toggle-todo") toggleTodo(id);
  else if (action === "edit-todo") openTodoDialog(id);
  else if (action === "delete-todo") askDeleteTodo(id);
}

function toggleTodo(id) {
  const todos = storage.get("todos", []);
  const todo = todos.find((item) => item.id === id);
  if (!todo) return;

  const doneOn = todo.doneOn === today ? null : today;
  storage.set(
    "todos",
    todos.map((item) => (item.id === id ? { ...item, doneOn } : item)),
  );
  render();
}

function onAddTodo(event) {
  event.preventDefault();
  const title = dom.newTitle.value.trim();
  if (!title) {
    showError(dom.addError, "Write the to-do first.");
    dom.newTitle.focus();
    return;
  }
  dom.addError.hidden = true;

  const todo = {
    id: uid(),
    title,
    dueDate: dom.newDate.value || null,
    doneOn: null,
    createdAt: new Date().toISOString(),
  };

  storage.set("todos", [...storage.get("todos", []), todo]);
  dom.newTitle.value = "";
  dom.newDate.value = "";
  render();
  dom.newTitle.focus();
}

function openTodoDialog(id) {
  editingTodoId = id || null;
  const todo = id ? storage.get("todos", []).find((item) => item.id === id) : null;

  dom.todoDialogTitle.textContent = todo ? "Edit to-do" : "New to-do";
  dom.todoTitleInput.value = todo ? todo.title : "";
  dom.todoDateInput.value = todo?.dueDate ?? "";
  dom.todoFormError.hidden = true;
  dom.todoDialog.showModal();
  dom.todoTitleInput.focus();
}

function onSaveTodo(event) {
  event.preventDefault();
  const title = dom.todoTitleInput.value.trim();
  if (!title) {
    showError(dom.todoFormError, "Write the to-do first.");
    dom.todoTitleInput.focus();
    return;
  }

  const dueDate = dom.todoDateInput.value || null;
  const todos = storage.get("todos", []);

  if (editingTodoId) {
    storage.set(
      "todos",
      todos.map((todo) => (todo.id === editingTodoId ? { ...todo, title, dueDate } : todo)),
    );
  } else {
    storage.set("todos", [
      ...todos,
      { id: uid(), title, dueDate, doneOn: null, createdAt: new Date().toISOString() },
    ]);
  }

  dom.todoDialog.close();
  render();
}

function askDeleteTodo(id) {
  const todo = storage.get("todos", []).find((item) => item.id === id);
  if (!todo) return;

  dom.confirmTitle.textContent = "Delete this to-do?";
  dom.confirmText.textContent = `"${todo.title}" will be removed. You cannot undo this.`;
  dom.confirmSubmit.textContent = "Delete";
  pendingConfirm = () => {
    storage.set(
      "todos",
      storage.get("todos", []).filter((item) => item.id !== id),
    );
    render();
  };
  dom.confirmDialog.showModal();
}

/* ---------- Habits ---------- */

/** The due weekdays of a habit on a date: the last change on or before it. */
function dueDaysOn(habit, iso) {
  const history = Array.isArray(habit.dueDays) ? habit.dueDays : [];
  let days = [];
  for (const entry of history) {
    if (entry.since <= iso) days = entry.days;
  }
  return days;
}

function withDueDays(history, since, days) {
  return [...history.filter((entry) => entry.since < since), { since, days }];
}

/** True when this day can be ticked: due, and today or yesterday. */
function canTickHabitDay(habit, iso) {
  if (iso !== today && iso !== addDays(today, -1)) return false;
  if (habit.createdAt && habit.createdAt > iso) return false;
  return dueDaysOn(habit, iso).includes(weekdayIndex(iso));
}

/**
 * The week of today. On Monday, yesterday is in last week: show that week
 * too, so yesterday can still be ticked. Skip it when the habit cannot be
 * ticked there.
 */
function weekStarts(habit) {
  const current = startOfWeek(today);
  const previous = startOfWeek(addDays(today, -1));
  if (current === previous) return [current];
  return canTickHabitDay(habit, addDays(today, -1)) ? [previous, current] : [current];
}

function dayCell(habit, iso, index) {
  const yesterday = addDays(today, -1);
  const due = dueDaysOn(habit, iso).includes(weekdayIndex(iso));
  const ticked = Boolean(habit.ticks && habit.ticks[iso]);
  const inWindow = iso === today || iso === yesterday;
  const canTap = canTickHabitDay(habit, iso);

  let state = "locked";
  if (ticked) state = "ticked";
  else if (!due) state = "off";
  else if (inWindow) state = "open";

  const parts = [`${WEEKDAY_NAMES[index]} ${dayNumber(iso)}`];
  if (!due) parts.push("not due");
  if (ticked) parts.push("done");
  if (iso === today) parts.push("today");
  if (iso === yesterday) parts.push("yesterday");

  const cell = el(
    "button",
    {
      type: "button",
      class: "week__cell",
      "data-action": "toggle-habit",
      "data-id": habit.id,
      "data-date": iso,
      "data-state": state,
      "aria-pressed": String(ticked),
      "aria-label": parts.join(", "),
      "aria-disabled": canTap ? null : "true",
    },
    el("span", { class: "week__label", text: WEEKDAY_LABELS[index] }),
    el(
      "span",
      { class: "week__dot" },
      ticked ? icon("check", 15) : String(dayNumber(iso)),
    ),
  );

  if (iso === today) {
    cell.classList.add("week__cell--today");
    cell.setAttribute("aria-current", "date");
  }
  return cell;
}

function habitCard(habit, index, total) {
  const card = el("article", { class: "habit" });

  card.append(
    el(
      "div",
      { class: "habit__head" },
      el("h3", { class: "habit__name", text: habit.name }),
      el(
        "div",
        { class: "habit__tools" },
        el(
          "button",
          {
            type: "button",
            class: "icon-btn",
            "data-action": "edit-habit",
            "data-id": habit.id,
            "aria-label": `Edit ${habit.name}`,
          },
          icon("pencil", 18),
        ),
        el(
          "button",
          {
            type: "button",
            class: "icon-btn",
            "data-action": "move-up",
            "data-id": habit.id,
            "aria-label": `Move ${habit.name} up`,
            disabled: index === 0,
          },
          icon("up", 18),
        ),
        el(
          "button",
          {
            type: "button",
            class: "icon-btn",
            "data-action": "move-down",
            "data-id": habit.id,
            "aria-label": `Move ${habit.name} down`,
            disabled: index === total - 1,
          },
          icon("down", 18),
        ),
      ),
    ),
  );

  const weeks = weekStarts(habit);
  weeks.forEach((weekStart, weekIndex) => {
    if (weeks.length > 1) {
      card.append(
        el("p", {
          class: "habit__week-label",
          text: weekIndex === 0 ? "Last week" : "This week",
        }),
      );
    }
    const row = el("div", { class: "habit__week" });
    for (let day = 0; day < 7; day += 1) {
      row.append(dayCell(habit, addDays(weekStart, day), day));
    }
    card.append(row);
  });

  return card;
}

function onHabitClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  if (button.getAttribute("aria-disabled") === "true") return;

  const { action, id, date } = button.dataset;
  if (action === "toggle-habit") toggleHabitDay(id, date);
  else if (action === "edit-habit") openHabitDialog(id);
  else if (action === "move-up") moveHabit(id, -1);
  else if (action === "move-down") moveHabit(id, 1);
}

function toggleHabitDay(id, iso) {
  const habits = storage.get("habits", []);
  const habit = habits.find((item) => item.id === id);
  if (!habit) return;
  if (!canTickHabitDay(habit, iso)) return;

  const ticks = { ...habit.ticks };
  if (ticks[iso]) delete ticks[iso];
  else ticks[iso] = true;

  storage.set(
    "habits",
    habits.map((item) => (item.id === id ? { ...item, ticks } : item)),
  );
  render();
}

function moveHabit(id, delta) {
  const habits = [...storage.get("habits", [])];
  const index = habits.findIndex((habit) => habit.id === id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= habits.length) return;

  const [item] = habits.splice(index, 1);
  habits.splice(target, 0, item);
  storage.set("habits", habits);
  render();
}

function openHabitDialog(id) {
  editingHabitId = id || null;
  const habit = id ? storage.get("habits", []).find((item) => item.id === id) : null;

  dom.habitDialogTitle.textContent = habit ? "Edit habit" : "New habit";
  dom.habitName.value = habit ? habit.name : "";

  const days = habit ? dueDaysOn(habit, today) : [1, 2, 3, 4, 5, 6, 7];
  dayInputs.forEach((input) => {
    input.checked = days.includes(Number(input.value));
  });

  dom.habitFormError.hidden = true;
  dom.habitDialog.showModal();
  dom.habitName.focus();
}

function onSaveHabit(event) {
  event.preventDefault();
  const name = dom.habitName.value.trim();
  const days = dayInputs
    .filter((input) => input.checked)
    .map((input) => Number(input.value))
    .sort((a, b) => a - b);

  if (!name) {
    showError(dom.habitFormError, "Give the habit a name.");
    dom.habitName.focus();
    return;
  }
  if (days.length === 0) {
    showError(dom.habitFormError, "Choose at least one day.");
    return;
  }

  const habits = storage.get("habits", []);

  if (editingHabitId) {
    const habit = habits.find((item) => item.id === editingHabitId);
    if (!habit) return;

    const currentDays = dueDaysOn(habit, today);
    const daysChanged = currentDays.join(",") !== days.join(",");
    storage.set(
      "habits",
      habits.map((item) =>
        item.id === habit.id
          ? {
              ...item,
              name,
              dueDays: daysChanged ? withDueDays(item.dueDays, today, days) : item.dueDays,
            }
          : item,
      ),
    );
  } else {
    if (habits.length >= MAX_HABITS) {
      showError(dom.habitFormError, `You have ${MAX_HABITS} habits. That is the most for now.`);
      return;
    }
    const habit = {
      id: uid(),
      name,
      createdAt: today,
      dueDays: [{ since: today, days }],
      ticks: {},
    };
    storage.set("habits", [...habits, habit]);
  }

  dom.habitDialog.close();
  render();
}

/* ---------- Render ---------- */

function renderTodos() {
  const items = todosForDay(today);
  dom.todoList.hidden = items.length === 0;
  dom.todoList.replaceChildren(...items.map((todo) => todoRow(todo)));
  dom.todoEmpty.hidden = items.length > 0;

  const upcoming = upcomingTodos(today);
  dom.upcoming.hidden = upcoming.length === 0;
  dom.upcomingList.replaceChildren(
    ...upcoming.map((todo) => todoRow(todo, { allowTick: false })),
  );
}

function renderHabits() {
  const habits = storage.get("habits", []);
  const atLimit = habits.length >= MAX_HABITS;

  dom.habitList.hidden = habits.length === 0;
  dom.habitList.replaceChildren(
    ...habits.map((habit, index) => habitCard(habit, index, habits.length)),
  );
  dom.habitEmpty.hidden = habits.length > 0;
  dom.habitEmpty.textContent = "No habits yet. Add your first habit below.";

  dom.habitAdd.disabled = atLimit;
  dom.habitLimit.hidden = !atLimit;
  dom.habitLimit.textContent = `You have ${MAX_HABITS} habits. That is the most for now.`;
}

function render() {
  dom.date.textContent = formatLong(today);
  renderTodos();
  renderHabits();
}
