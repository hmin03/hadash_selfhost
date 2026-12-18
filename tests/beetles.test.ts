import { describe, expect, it } from "vitest";
import { BEETLES, beetleOfTheDay } from "../web/src/themes/beetle/facts.js";

const day = (n: number) => new Date(2026, 0, 1 + n, 15, 0);

describe("beetle of the day", () => {
  it("shows every beetle once per round, in a different order each round", () => {
    const n = BEETLES.length;
    const orders: string[] = [];
    for (let r = 0; r < 6; r++) {
      const names = Array.from({ length: n }, (_, i) => beetleOfTheDay(day(r * n + i)).beetle.name);
      expect(new Set(names).size).toBe(n);
      orders.push(names.join("|"));
    }
    expect(new Set(orders).size).toBe(orders.length);
  });

  it("never repeats a beetle on two days in a row, even across rounds", () => {
    for (let d = 1; d < BEETLES.length * 40; d++) {
      expect(beetleOfTheDay(day(d)).beetle.name).not.toBe(beetleOfTheDay(day(d - 1)).beetle.name);
    }
  });

  it("moves to the next fact for each beetle when a new round starts", () => {
    const n = BEETLES.length;
    const first = beetleOfTheDay(day(0));
    const later = Array.from({ length: n }, (_, i) => beetleOfTheDay(day(n + i))).find((b) => b.beetle === first.beetle)!;
    expect(later.round).toBe(1);
    expect(later.fact).not.toBe(first.fact);
    expect(first.beetle.facts).toContain(later.fact);
  });

  it("gives every beetle several facts and field-guide details", () => {
    for (const b of BEETLES) {
      expect(b.facts.length).toBeGreaterThanOrEqual(3);
      expect(b.diet && b.grub && b.adultLife).toBeTruthy();
    }
  });

  it("is the same all day and doesn't reset in January", () => {
    const morning = new Date(2027, 0, 1, 7);
    const night = new Date(2027, 0, 1, 23);
    expect(beetleOfTheDay(morning).beetle).toBe(beetleOfTheDay(night).beetle);
    expect(beetleOfTheDay(morning).round).toBeGreaterThan(0);
  });
});
