import { describe, expect, it } from "vitest";
import { normalizeConfig } from "../server/src/config/normalize.js";
import { buildAgenda, compileFilter, patternError } from "../shared/calendar.js";

describe("calendar filters", () => {
  it("shows everything with no patterns", () => {
    expect(compileFilter(undefined)("Anything")).toBe(true);
    expect(compileFilter({ allow: [], block: [] })("Anything")).toBe(true);
  });

  it("matches keywords anywhere in the title, ignoring case", () => {
    const passes = compileFilter({ allow: ["soccer", "Piano lesson"], block: [] });
    expect(passes("Emma SOCCER practice")).toBe(true);
    expect(passes("piano Lesson")).toBe(true);
    expect(passes("Dentist")).toBe(false);
  });

  it("reads /pattern/ as a case-insensitive regex", () => {
    const passes = compileFilter({ allow: [], block: ["/^(busy|private)$/"] });
    expect(passes("Busy")).toBe(false);
    expect(passes("busy with soccer")).toBe(true);
  });

  it("lets block patterns win over allow patterns", () => {
    const passes = compileFilter({ allow: ["soccer"], block: ["cancelled"] });
    expect(passes("Soccer")).toBe(true);
    expect(passes("Soccer (cancelled)")).toBe(false);
  });

  it("ignores blank and invalid patterns", () => {
    expect(patternError("/(unclosed/")).not.toBe("");
    expect(patternError("/x/g")).not.toBe("");
    expect(patternError("(not a regex, just a keyword")).toBe("");
    const passes = compileFilter({ allow: ["  ", "/(unclosed/"], block: [] });
    expect(passes("Anything")).toBe(true);
  });

  it("filters each calendar's events in the agenda by its own lists", () => {
    const now = new Date(2026, 11, 18, 9, 0);
    const days = buildAgenda(
      {
        "calendar.school": { events: [{ start: "2026-12-18", summary: "Early release" }, { start: "2026-12-18", summary: "Staff meeting" }] },
        "calendar.family": { events: [{ start: "2026-12-18", summary: "Staff meeting" }, { start: "2026-12-18", summary: "Pizza night" }] },
      },
      now,
      1,
      { "calendar.school": { allow: ["release", "/no school/"], block: [] }, "calendar.family": { allow: [], block: ["pizza"] } },
    );
    // Staff meeting is left out of school by its show-only list but still comes from family.
    expect(days[0]?.events.map((e) => [e.title, e.calendar])).toEqual([
      ["Early release", "calendar.school"],
      ["Staff meeting", "calendar.family"],
    ]);
  });

  it("hides an event from every calendar that has it once one calendar hides it", () => {
    const now = new Date(2026, 11, 20, 9, 0);
    const days = buildAgenda(
      {
        "calendar.school": { events: [{ start: "2026-12-21", end: "2026-12-22", summary: "Winter Break" }] },
        "calendar.family": { events: [{ start: "2026-12-21", end: "2026-12-22", summary: "Winter Break" }, { start: "2026-12-21", summary: "Dinner" }] },
      },
      now,
      3,
      { "calendar.school": { allow: [], block: ["GPS –", "Board", "Break"] } },
    );
    expect(days.flatMap((d) => d.events.map((e) => e.title))).toEqual(["Dinner"]);
  });

  it("normalizes filters: only for chosen calendars, trimmed, valid and non-empty", () => {
    const c = normalizeConfig({
      displays: [
        {
          id: "kidS",
          kind: "kid",
          calendars: ["calendar.a", "calendar.b"],
          calendarFilters: {
            "calendar.a": { allow: [" soccer ", "", "soccer", "/(bad/", 7], block: ["/^busy$/"] },
            "calendar.b": { allow: [""], block: [] },
            "calendar.gone": { allow: ["x"], block: [] },
          },
        },
      ],
    });
    expect(c.displays[0]?.calendarFilters).toEqual({ "calendar.a": { allow: ["soccer"], block: ["/^busy$/"] } });
  });
});
