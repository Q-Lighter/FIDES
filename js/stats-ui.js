/**
 * Stats screen: this week, the four-week trend and each current habit.
 *
 * All saved data goes through the storage module. Dates are local dates:
 * "YYYY-MM-DD" on this phone. The rules live in js/stats.js.
 * Numbers only: no praise and no telling-off. Archived habits are not shown.
 */

import { storage } from "./storage.js";
import { formatDayMonth, formatWeekRange, localISO, startOfWeek } from "./dates.js";
import {
  habitFourWeekText,
  habitSummaries,
  recentWeeks,
  weekDoneText,
  weekStats,
  weekTrendText,
} from "./stats.js";

const dom = {};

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

/* ---------- Start ---------- */

export function initStats() {
  dom.weekRange = document.getElementById("stats-week-range");
  dom.weekDone = document.getElementById("stats-week-done");
  dom.weekPercent = document.getElementById("stats-week-percent");
  dom.trend = document.getElementById("trend-bars");
  dom.trendList = document.getElementById("trend-list");
  dom.habitList = document.getElementById("habit-stats");
  dom.habitEmpty = document.getElementById("habit-stats-empty");

  // Any saved change (a tick, a habit, a pause) can change the numbers.
  storage.subscribe(render);
  render();
}

/** Called by the app when the clock may have moved to a new day. */
export function refreshStats() {
  render();
}

/* ---------- Render ---------- */

function renderTrend(weeks) {
  dom.trend.replaceChildren(
    ...weeks.map((week) => {
      const percent = week.percent;
      const height = percent === null ? "0%" : `${percent}%`;
      const bar = el("div", { class: "trend__bar" });
      bar.style.height = height;

      return el(
        "div",
        { class: `trend__col${week.current ? " trend__col--current" : ""}`, "aria-hidden": "true" },
        el("div", { class: "trend__track" }, bar),
        el("span", { class: "trend__pct", text: weekTrendText(week).split(": ")[1] }),
        el("span", { class: "trend__date", text: formatDayMonth(week.weekStart) }),
        week.current ? el("span", { class: "trend__tag", text: "This week" }) : null,
      );
    }),
  );

  dom.trendList.replaceChildren(
    ...weeks.map((week) =>
      el(
        "li",
        { class: week.current ? "trend__item trend__item--current" : "trend__item" },
        el("span", {
          text: `${weekTrendText(week)}${week.current ? " (this week)" : ""}`,
        }),
      ),
    ),
  );
}

function habitCard(summary) {
  const classes = `stat-habit${summary.paused ? " stat-habit--paused" : ""}`;
  const hasPercent = summary.percent !== null;

  const bar = el("div", { class: "progress__fill" });
  bar.style.width = hasPercent ? `${summary.percent}%` : "0%";

  const progress = el(
    "div",
    {
      class: `progress${hasPercent ? "" : " progress--empty"}`,
      role: hasPercent ? "progressbar" : null,
      "aria-label": `${summary.name}: last four weeks`,
      "aria-valuemin": hasPercent ? "0" : null,
      "aria-valuemax": hasPercent ? "100" : null,
      "aria-valuenow": hasPercent ? String(summary.percent) : null,
      "aria-hidden": hasPercent ? null : "true",
    },
    bar,
  );

  return el(
    "article",
    { class: classes },
    el(
      "div",
      { class: "stat-habit__head" },
      el("h3", { class: "stat-habit__name", text: summary.name }),
      summary.paused ? el("span", { class: "habit__badge", text: "Paused" }) : null,
    ),
    el("p", { class: "stat-habit__line", text: habitFourWeekText(summary) }),
    progress,
    el("p", {
      class: "stat-habit__meta",
      text: `Streak ${summary.currentStreak} · Best ${summary.bestStreak}`,
    }),
  );
}

function render() {
  const today = localISO();
  const habits = storage.get("habits", []);
  const currentStart = startOfWeek(today);
  const current = weekStats(habits, currentStart, today);

  dom.weekRange.textContent = `Week of ${formatWeekRange(currentStart)}`;
  dom.weekDone.textContent = weekDoneText(current);
  dom.weekPercent.hidden = current.percent === null;
  dom.weekPercent.textContent = current.percent === null ? "" : `${current.percent}%`;

  renderTrend(recentWeeks(habits, today));

  const summaries = habitSummaries(habits, today);
  dom.habitList.hidden = summaries.length === 0;
  dom.habitEmpty.hidden = summaries.length > 0;
  dom.habitList.replaceChildren(...summaries.map(habitCard));
}
