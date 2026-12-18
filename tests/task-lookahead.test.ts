import { describe, expect, it } from "vitest";
import { agendaDayLabel } from "../shared/calendar.js";
import { dueLabel, filterTasksByDue } from "../shared/tasks.js";

// Friday, December 18 2026, mid-afternoon local time.
const now = new Date(2026, 11, 18, 15, 0);
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString();

const tasks = [
  { id: 1, title: "No date", done: false, due: null },
  { id: 2, title: "Next week", done: false, due: at(25) },
  { id: 3, title: "Tomorrow", done: false, due: at(19) },
  { id: 4, title: "Late", done: false, due: at(16) },
  { id: 5, title: "Today, late evening", done: false, due: at(18, 23) },
  { id: 6, title: "Done today, due later", done: true, due: at(28) },
];
const ids = (list: { id: number }[]) => list.map((t) => t.id);

describe("filterTasksByDue", () => {
  it("keeps every task with no look-ahead, sorted by due day with undated and overdue first", () => {
    expect(ids(filterTasksByDue(tasks, now, 0, true))).toEqual([1, 4, 5, 3, 2, 6]);
  });

  it("with 1 day keeps today, overdue, undated and done tasks", () => {
    expect(ids(filterTasksByDue(tasks, now, 1, true))).toEqual([1, 4, 5, 6]);
  });

  it("with 2 days adds tomorrow, and can hide undated tasks", () => {
    expect(ids(filterTasksByDue(tasks, now, 2, false))).toEqual([4, 5, 3, 6]);
  });

  it("with a week stops before the 7th day", () => {
    expect(ids(filterTasksByDue(tasks, now, 7, true))).toEqual([1, 4, 5, 3, 6]);
    expect(ids(filterTasksByDue(tasks, now, 8, true))).toEqual([1, 4, 5, 3, 2, 6]);
  });
});

describe("labels", () => {
  it("labels due dates relative to today", () => {
    expect(dueLabel(null, now)).toBe("");
    expect(dueLabel(at(18, 23), now)).toBe("");
    expect(dueLabel(at(16), now, "en-US")).toBe("Overdue");
    expect(dueLabel(at(19), now, "en-US")).toBe("Tomorrow");
    expect(dueLabel(at(22), now, "en-US")).toBe("Tue");
    expect(dueLabel(at(28), now, "en-US")).toBe("Dec 28");
  });

  it("adds the date to agenda days a week or more away", () => {
    const day = (d: number) => new Date(2026, 11, d);
    expect(agendaDayLabel(day(18), now)).toBe("Today");
    expect(agendaDayLabel(day(19), now)).toBe("Tomorrow");
    expect(agendaDayLabel(day(21), now, "long", "en-US")).toBe("Monday");
    expect(agendaDayLabel(day(28), now, "long", "en-US")).toBe("Mon, Dec 28");
    expect(agendaDayLabel(day(21), now, "short", "en-US")).toBe("Mon");
    expect(agendaDayLabel(day(28), now, "short", "en-US")).toBe("Dec 28");
  });
});
