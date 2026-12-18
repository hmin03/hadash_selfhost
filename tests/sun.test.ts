import { describe, expect, it } from "vitest";
import { isDark } from "../shared/sun.js";

const at = (h: number, m = 0) => new Date(2026, 11, 18, h, m);
const sunDay = { state: "above_horizon", attributes: { next_setting: at(17, 30).toISOString(), next_rising: new Date(2026, 11, 19, 7, 15).toISOString() } };
const sunNight = { state: "below_horizon", attributes: { next_setting: new Date(2026, 11, 19, 17, 30).toISOString(), next_rising: new Date(2026, 11, 19, 7, 15).toISOString() } };

describe("isDark", () => {
  it("honours fixed modes", () => {
    expect(isDark({ mode: "light", offsetMin: 0 }, sunNight, at(23))).toBe(false);
    expect(isDark({ mode: "dark", offsetMin: 0 }, sunDay, at(12))).toBe(true);
  });

  it("follows the sun with no offset", () => {
    expect(isDark({ mode: "auto", offsetMin: 0 }, sunDay, at(12))).toBe(false);
    expect(isDark({ mode: "auto", offsetMin: 0 }, sunNight, at(23))).toBe(true);
  });

  it("goes dark early and wakes early with a negative offset", () => {
    expect(isDark({ mode: "auto", offsetMin: -30 }, sunDay, at(17, 0))).toBe(true);
    expect(isDark({ mode: "auto", offsetMin: -30 }, sunDay, at(16, 59))).toBe(false);
    expect(isDark({ mode: "auto", offsetMin: -30 }, sunNight, new Date(2026, 11, 19, 6, 50))).toBe(false);
    expect(isDark({ mode: "auto", offsetMin: -30 }, sunNight, new Date(2026, 11, 19, 6, 40))).toBe(true);
  });

  it("stays light a bit after sunset with a positive offset", () => {
    expect(isDark({ mode: "auto", offsetMin: 30 }, sunNight, at(17, 45))).toBe(false);
    expect(isDark({ mode: "auto", offsetMin: 30 }, sunNight, at(18, 5))).toBe(true);
  });

  it("falls back to the clock without sun data", () => {
    expect(isDark({ mode: "auto", offsetMin: 0 }, undefined, at(20))).toBe(true);
    expect(isDark({ mode: "auto", offsetMin: 0 }, undefined, at(10))).toBe(false);
  });
});
