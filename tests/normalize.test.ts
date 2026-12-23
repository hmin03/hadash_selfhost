import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeConfig } from "../server/src/config/normalize.js";
import { ConfigStore } from "../server/src/config/store.js";
import { dashboardTitle, SECRET_MASK } from "../shared/types.js";

describe("normalizeConfig", () => {
  it("seeds the five planned displays when there is no config", () => {
    expect(normalizeConfig(undefined).displays.map((d) => d.id)).toEqual(["kidS", "kidL", "parentS", "parentH", "frame"]);
  });

  it("drops bad ids, bad URLs and unknown displays in alert rules", () => {
    const c = normalizeConfig({
      connections: { ha: { url: "javascript:alert(1)", token: "t" }, vikunja: { url: "http://v:3456/", token: "" } },
      displays: [
        { id: "kidS", kind: "kid", entities: ["light.a", "not an entity", "light.a"], calendars: ["calendar.x", "light.a"] },
        { id: "../etc", kind: "kid" },
      ],
      alertRules: [{ id: "r", entityId: "sensor.x", displays: ["kidS", "ghost"] }],
    });
    expect(c.connections.ha.url).toBe("");
    expect(c.connections.vikunja.url).toBe("http://v:3456");
    expect(c.displays.map((d) => d.id)).toEqual(["kidS"]);
    expect(c.displays[0]?.entities).toEqual(["light.a"]);
    expect(c.displays[0]?.calendars).toEqual(["calendar.x"]);
    expect(c.alertRules[0]?.displays).toEqual(["kidS"]);
  });
});

describe("smart display (hub)", () => {
  it("keeps the hub type, follows the sun and pops up the doorbell by default", () => {
    const hub = normalizeConfig({ displays: [{ id: "kitchen", kind: "hub", theme: "hub" }] }).displays[0]!;
    expect(hub.kind).toBe("hub");
    // The short-lived "hub" theme moves to Material, which the hub shares with parent tablets.
    expect(hub.theme).toBe("material");
    expect(hub.themeSchedule.mode).toBe("auto");
    expect(hub.doorbell.enabled).toBe(true);
  });
});

describe("hourly forecast setting", () => {
  it("is on unless a display turns it off", () => {
    const c = normalizeConfig({ displays: [{ id: "a", kind: "parent" }, { id: "b", kind: "hub", showHourly: false }, { id: "c", showHourly: "no" }] });
    expect(c.displays.map((d) => d.showHourly)).toEqual([true, false, true]);
  });
});

describe("alert sounds", () => {
  it("defaults old rules to silent and drops unknown sounds and repeat intervals", () => {
    const c = normalizeConfig({
      displays: [{ id: "kidS", kind: "kid" }],
      alertRules: [
        { id: "old", entityId: "sensor.x", severity: "critical", displays: ["kidS"] },
        { id: "bad", entityId: "sensor.x", sound: "airhorn", repeatSec: 7, volume: 250, displays: ["kidS"] },
        { id: "ok", entityId: "sensor.x", sound: "klaxon", repeatSec: 60, volume: 42.4, displays: ["kidS"] },
      ],
    });
    const [old, bad, ok] = c.alertRules;
    expect(old).toMatchObject({ sound: "none", repeatSec: 0, volume: 80 });
    expect(bad).toMatchObject({ sound: "none", repeatSec: 0, volume: 100 });
    expect(ok).toMatchObject({ sound: "klaxon", repeatSec: 60, volume: 42 });
  });
});

describe("control display names", () => {
  it("keeps trimmed aliases only for the display's own entities", () => {
    const c = normalizeConfig({
      displays: [
        {
          id: "kidS",
          kind: "kid",
          entities: ["light.lamp", "switch.fan"],
          entityNames: { "light.lamp": "  Reading   lamp ", "switch.fan": "   ", "light.other": "Ghost", "switch.x": 5 },
        },
      ],
    });
    expect(c.displays[0]?.entityNames).toEqual({ "light.lamp": "Reading lamp" });
  });

  it("defaults to no aliases and caps their length", () => {
    const c = normalizeConfig({
      displays: [
        { id: "a", entities: ["light.a"] },
        { id: "b", entities: ["light.a"], entityNames: { "light.a": "x".repeat(200) } },
      ],
    });
    expect(c.displays[0]?.entityNames).toEqual({});
    expect(c.displays[1]?.entityNames["light.a"]).toHaveLength(60);
  });
});

describe("control entity attributes", () => {
  it("keeps trimmed attribute names only for the display's own HA entities", () => {
    const c = normalizeConfig({
      displays: [
        {
          id: "parentS",
          kind: "parent",
          entities: ["climate.hall", "sensor.temp", "ma:player_1"],
          entityAttributes: {
            "climate.hall": "  current_humidity  ",
            "sensor.temp": "   ",
            "ma:player_1": "volume_level",
            "light.other": "brightness",
            "climate.x": 123,
          },
        },
      ],
    });
    expect(c.displays[0]?.entityAttributes).toEqual({ "climate.hall": "current_humidity" });
  });

  it("defaults to empty and caps attribute length", () => {
    const c = normalizeConfig({
      displays: [
        { id: "a", entities: ["sensor.a"] },
        { id: "b", entities: ["sensor.a"], entityAttributes: { "sensor.a": "x".repeat(200) } },
      ],
    });
    expect(c.displays[0]?.entityAttributes).toEqual({});
    expect(c.displays[1]?.entityAttributes["sensor.a"]).toHaveLength(80);
  });
});

describe("event location option", () => {
  it("is off by default and kept when turned on", () => {
    const c = normalizeConfig({
      displays: [
        { id: "a", kind: "parent" },
        { id: "b", kind: "parent", showEventLocation: true },
        { id: "c", kind: "parent", showEventLocation: "yes" },
      ],
    });
    expect(c.displays.map((d) => d.showEventLocation)).toEqual([false, true, false]);
  });
});

describe("look-ahead options", () => {
  it("defaults to a week of events (2 days on the Frame TV) and all open tasks", () => {
    const c = normalizeConfig({ displays: [{ id: "a", kind: "kid" }, { id: "f", kind: "frame" }] });
    expect(c.displays.map((d) => [d.calendarDays, d.taskDays, d.showUndatedTasks])).toEqual([
      [7, 0, true],
      [2, 0, true],
    ]);
  });

  it("keeps whole days between the limits", () => {
    const c = normalizeConfig({
      displays: [
        { id: "a", kind: "kid", calendarDays: 14, taskDays: 3, showUndatedTasks: false },
        { id: "b", kind: "kid", calendarDays: 0, taskDays: -2 },
        { id: "c", kind: "kid", calendarDays: 400, taskDays: 99.6 },
        { id: "d", kind: "kid", calendarDays: "3", taskDays: "1" },
      ],
    });
    expect(c.displays.map((d) => [d.calendarDays, d.taskDays])).toEqual([
      [14, 3],
      [1, 0],
      [30, 30],
      [7, 0],
    ]);
    expect(c.displays[0]?.showUndatedTasks).toBe(false);
  });
});

describe("ConfigStore", () => {
  it("masks tokens for the admin page and keeps them when the mask is sent back", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hadash-"));
    const store = await ConfigStore.open(dir);
    const cfg = store.get();
    await store.update({ ...cfg, connections: { ...cfg.connections, ha: { url: "http://ha:8123", token: "secret-token" } } });

    const masked = store.masked();
    expect(masked.connections.ha.token).toBe(SECRET_MASK);
    expect(JSON.stringify(masked)).not.toContain("secret-token");

    await store.update(masked);
    expect(store.get().connections.ha.token).toBe("secret-token");
    expect(JSON.parse(await readFile(path.join(dir, "config.json"), "utf8")).connections.ha.token).toBe("secret-token");

    const pub = store.publicDisplay("kidS");
    expect(JSON.stringify(pub)).not.toContain("secret-token");
  });
});

describe("dashboard title", () => {
  it("defaults to blank and keeps a trimmed, single-line, capped title", () => {
    expect(normalizeConfig(undefined).displays.every((d) => d.title === "")).toBe(true);
    const c = normalizeConfig({
      displays: [
        { id: "kidS", kind: "kid", title: "  Mia's\n  Kitty   Board " },
        { id: "kidL", kind: "kid", title: "x".repeat(200) },
        { id: "frame", kind: "frame", title: 42 },
      ],
    });
    expect(c.displays.map((d) => d.title)).toEqual(["Mia's Kitty Board", "x".repeat(60), ""]);
  });

  it("falls back to the theme's default when blank", () => {
    const d = normalizeConfig({ displays: [{ id: "kidL", kind: "kid" }] }).displays[0]!;
    expect(dashboardTitle(d, "kidL's Field Journal")).toBe("kidL's Field Journal");
    expect(dashboardTitle({ ...d, title: "Bug Lab" }, "kidL's Field Journal")).toBe("Bug Lab");
  });
});

describe("light/dark defaults", () => {
  it("starts each display from its theme's original look", () => {
    const modes = Object.fromEntries(normalizeConfig(undefined).displays.map((d) => [d.id, d.themeSchedule.mode]));
    expect(modes).toEqual({ kidS: "light", kidL: "light", parentS: "auto", parentH: "auto", frame: "dark" });
    expect(normalizeConfig({ version: 2, displays: [{ id: "k", kind: "kid", theme: "rpg" }] }).displays[0].themeSchedule.mode).toBe("dark");
  });

  it("moves version 1 kid and frame displays to their theme's look, and keeps parent choices", () => {
    const c = normalizeConfig({
      version: 1,
      displays: [
        { id: "kidS", kind: "kid", theme: "rpg", themeSchedule: { mode: "light", offsetMin: 0 } },
        { id: "kidL", kind: "kid", theme: "beetle", themeSchedule: { mode: "light", offsetMin: 0 } },
        { id: "frame", kind: "frame", theme: "frame", themeSchedule: { mode: "light", offsetMin: 0 } },
        { id: "parentS", kind: "parent", theme: "material", themeSchedule: { mode: "light", offsetMin: 15 } },
      ],
    });
    expect(c.version).toBe(2);
    expect(c.displays.map((d) => d.themeSchedule.mode)).toEqual(["dark", "light", "dark", "light"]);
    expect(c.displays[3].themeSchedule.offsetMin).toBe(15);
  });

  it("keeps a version 2 choice of light for a dark-first theme", () => {
    const c = normalizeConfig({ version: 2, displays: [{ id: "kidS", kind: "kid", theme: "rpg", themeSchedule: { mode: "light" } }] });
    expect(c.displays[0].themeSchedule.mode).toBe("light");
  });

  it("keeps a known gradient, and gives older or unknown values the original Aurora", () => {
    const c = normalizeConfig({
      displays: [
        { id: "a", kind: "parent", theme: "material", gradient: "ocean" },
        { id: "b", kind: "parent", theme: "material", gradient: "neon" },
        { id: "c", kind: "parent", theme: "material" },
      ],
    });
    expect(c.displays.map((d) => d.gradient)).toEqual(["ocean", "aurora", "aurora"]);
  });
});
