import { describe, expect, it } from "vitest";
import { lonLatToTile, tilesForView } from "../shared/tiles.js";

describe("tile math", () => {
  it("matches known tile coordinates", () => {
    const t = lonLatToTile(0, 0, 1);
    expect(t.x).toBeCloseTo(1);
    expect(t.y).toBeCloseTo(1);
    // Austin, TX at zoom 7 is tile (29, 52).
    const a = lonLatToTile(-97.74, 30.27, 7);
    expect(Math.floor(a.x)).toBe(29);
    expect(Math.floor(a.y)).toBe(52);
  });

  it("covers the view and centres the point", () => {
    const tiles = tilesForView(-97.74, 30.27, 7, 512, 384);
    const c = lonLatToTile(-97.74, 30.27, 7);
    const centre = tiles.find((t) => t.x === Math.floor(c.x) && t.y === Math.floor(c.y))!;
    // The point should land in the middle of the view.
    expect(centre.left + (c.x % 1) * 256).toBeCloseTo(256, 0);
    expect(centre.top + (c.y % 1) * 256).toBeCloseTo(192, 0);
    expect(Math.min(...tiles.map((t) => t.left))).toBeLessThanOrEqual(0);
    expect(Math.max(...tiles.map((t) => t.left + 256))).toBeGreaterThanOrEqual(512);
  });
});
