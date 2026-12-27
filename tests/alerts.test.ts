import { describe, expect, it } from "vitest";
import { evaluateAlerts, ruleMatches } from "../shared/alerts.js";
import type { AlertRule } from "../shared/types.js";

const rule = (patch: Partial<AlertRule>): AlertRule => ({
  id: "r1",
  name: "Roborock error",
  enabled: true,
  uptimeKuma: null,
  entityId: "sensor.roborock_error",
  attribute: "",
  operator: "not_in",
  value: "none, unknown",
  message: "{name}: {state}",
  severity: "warning",
  sound: "none",
  repeatSec: 0,
  volume: 80,
  displays: ["frame"],
  ...patch,
});

const state = (s: string, attributes: Record<string, unknown> = {}) => ({
  entity_id: "sensor.roborock_error",
  state: s,
  attributes: { friendly_name: "Roborock", ...attributes },
});

describe("ruleMatches", () => {
  it("handles list operators case-insensitively", () => {
    expect(ruleMatches(rule({}), state("None"))).toBe(false);
    expect(ruleMatches(rule({}), state("main_brush_jammed"))).toBe(true);
    expect(ruleMatches(rule({ operator: "in", value: "a, B" }), state("b"))).toBe(true);
  });

  it("does not trip value comparisons when the entity is offline", () => {
    expect(ruleMatches(rule({ operator: "neq", value: "ok" }), state("unavailable"))).toBe(false);
    expect(ruleMatches(rule({ operator: "unavailable" }), state("unavailable"))).toBe(true);
    expect(ruleMatches(rule({ operator: "unavailable" }), undefined)).toBe(true);
  });

  it("compares numbers and attributes", () => {
    expect(ruleMatches(rule({ operator: "lt", value: "20" }), state("15"))).toBe(true);
    expect(ruleMatches(rule({ operator: "gt", value: "20" }), state("abc"))).toBe(false);
    expect(
      ruleMatches(rule({ attribute: "battery", operator: "lt", value: "10" }), state("docked", { battery: 5 })),
    ).toBe(true);
  });
});

describe("evaluateAlerts", () => {
  it("only returns enabled rules for the display, most severe first, with the message filled in", () => {
    const rules = [
      rule({ id: "a", severity: "info", operator: "eq", value: "x", message: "" }),
      rule({ id: "b", severity: "critical", operator: "eq", value: "x" }),
      rule({ id: "c", enabled: false, operator: "eq", value: "x" }),
      rule({ id: "d", displays: ["kidS"], operator: "eq", value: "x" }),
    ];
    const out = evaluateAlerts(rules, "frame", { "sensor.roborock_error": state("x") });
    expect(out.map((a) => a.ruleId)).toEqual(["b", "a"]);
    expect(out[0]?.message).toBe("Roborock: x");
    expect(out[1]?.message).toBe("Roborock error: x");
  });

  it("carries each rule's sound settings onto its alert", () => {
    const out = evaluateAlerts(
      [rule({ severity: "critical", operator: "eq", value: "x", sound: "siren", repeatSec: 30, volume: 60 })],
      "frame",
      { "sensor.roborock_error": state("x") },
    );
    expect(out[0]).toMatchObject({ severity: "critical", sound: "siren", repeatSec: 30, volume: 60 });
  });
});
