import { describe, expect, it } from "vitest";
import { msUntilNextTick } from "../web/src/display/data.js";

const at = (time: string) => Date.parse(`2026-12-23T${time}Z`);

describe("msUntilNextTick", () => {
  it.each([10_000, 15_000, 60_000])("lands on the start of the minute with a %i ms refresh", (interval) => {
    expect(msUntilNextTick(at("05:09:55.250"), interval)).toBe(4_750);
  });

  it("waits a full interval when it is already on the boundary", () => {
    expect(msUntilNextTick(at("05:10:00.000"), 10_000)).toBe(10_000);
  });

  it("tries again right away when a timer fired just before the boundary", () => {
    expect(msUntilNextTick(at("05:09:59.999"), 15_000)).toBe(1);
  });
});
