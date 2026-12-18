import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { describeEquipment, moveRange, moveTarget, readThermostat } from "../web/src/display/climate.js";
import { rangeText, toTile } from "../web/src/display/controls.js";
import { displayEntityAllowlist, type DisplayConfig } from "../shared/types.js";

const ent = (entity_id: string, state: string, attributes: Record<string, unknown>) =>
  ({ entity_id, state, attributes }) as unknown as HassEntity;

// An ecobee added through HomeKit Device, as Home Assistant reports it.
const homekit: HassEntities = {
  "climate.home": ent("climate.home", "heat_cool", {
    hvac_modes: ["off", "heat", "cool", "heat_cool"],
    temperature_unit: "°F",
    min_temp: 45,
    max_temp: 92,
    min_humidity: 20,
    max_humidity: 50,
    fan_modes: ["on", "auto"],
    current_temperature: 68,
    temperature: null,
    target_temp_high: 75,
    target_temp_low: 68,
    current_humidity: 35,
    humidity: 37,
    fan_mode: "auto",
    hvac_action: "idle",
    friendly_name: "Home",
    supported_features: 399,
  }),
  "select.home_current_mode": ent("select.home_current_mode", "home", { options: ["home", "sleep", "away"] }),
  "button.home_clear_hold": ent("button.home_clear_hold", "2026-05-18T20:56:21Z", {}),
};

// The ecobee cloud integration.
const cloud: HassEntities = {
  "climate.hallway": ent("climate.hallway", "heat", {
    hvac_modes: ["heat_cool", "heat", "cool", "off"],
    min_temp: 45,
    max_temp: 92,
    current_temperature: 69.5,
    temperature: 70,
    target_temp_low: null,
    target_temp_high: null,
    fan_modes: ["on", "auto"],
    fan_mode: "auto",
    preset_modes: ["Home", "Away", "Sleep", "Movie night", "away_indefinitely"],
    preset_mode: "temp",
    hvac_action: "heating",
    equipment_running: "heatPump,fan",
    fan_min_on_time: 10,
    climate_mode: "Home",
    supported_features: 411,
  }),
};

describe("reading an ecobee", () => {
  it("finds HomeKit Device's comfort select and clear-hold button", () => {
    const t = readThermostat("climate.home", homekit);
    expect(t.ecobee).toBe("homekit");
    expect(t.modes.map((m) => m.label)).toEqual(["Off", "Heat", "Cool", "Auto"]);
    expect([t.low, t.high, t.target]).toEqual([68, 75, null]);
    expect(t.comfort).toEqual({
      current: "home",
      selectId: "select.home_current_mode",
      options: [
        { value: "home", label: "Home" },
        { value: "sleep", label: "Sleep" },
        { value: "away", label: "Away" },
      ],
    });
    expect(t.resume).toEqual({ kind: "button", entityId: "button.home_clear_hold" });
    expect(t.targetHumidity).toBe(37);
    expect(t.fanMinOnTime).toBeNull();
    expect(t.action).toBe("Idle");
    expect(t.gap).toBe(5);
  });

  it("reads the cloud integration's presets, hold, equipment and fan minimum", () => {
    const t = readThermostat("climate.hallway", cloud);
    expect(t.ecobee).toBe("ecobee");
    expect(t.comfort?.options.map((o) => o.label)).toEqual(["Home", "Away", "Sleep", "Movie night", "Away (hold)"]);
    expect(t.comfort?.current).toBeNull();
    expect(t.hold).toBe("Temperature hold");
    expect(t.resume).toEqual({ kind: "ecobee" });
    expect(t.equipment).toBe("Heat pump, Fan");
    expect(t.fanMinOnTime).toBe(10);
    expect(t.targetHumidity).toBeNull();
    expect(t.target).toBe(70);
  });

  it("works for a plain thermostat with no ecobee extras", () => {
    const t = readThermostat("climate.x", { "climate.x": ent("climate.x", "cool", { hvac_modes: ["off", "cool"], temperature: 24, temperature_unit: "°C" }) });
    expect(t.ecobee).toBeNull();
    expect(t.comfort).toBeNull();
    expect(t.resume).toBeNull();
    expect(t.step).toBe(0.5);
  });

  it("names ecobee equipment", () => {
    expect(describeEquipment("compCool1,auxHeat2")).toBe("Comp cool 1, Aux heat 2");
  });
});

describe("setpoints", () => {
  const t = { min: 45, max: 92, gap: 5, step: 1 };
  it("pushes the other setpoint to keep heat and cool apart", () => {
    expect(moveRange(t, 68, 75, "low", 1)).toEqual({ low: 69, high: 75 });
    expect(moveRange(t, 70, 75, "low", 1)).toEqual({ low: 71, high: 76 });
    expect(moveRange(t, 70, 75, "high", -1)).toEqual({ low: 69, high: 74 });
  });
  it("stays inside the thermostat's limits", () => {
    expect(moveRange(t, 45, 80, "low", -1)).toEqual({ low: 45, high: 80 });
    expect(moveRange(t, 60, 92, "high", 1)).toEqual({ low: 60, high: 92 });
    expect(moveTarget(t, 92, 1)).toBe(92);
  });
});

describe("climate tiles", () => {
  it("shows the heat/cool range in auto mode", () => {
    expect(rangeText(toTile("climate.home", homekit["climate.home"]))).toBe("68–75°");
    expect(rangeText(toTile("climate.hallway", cloud["climate.hallway"]))).toBeNull();
  });

  it("lets a display use a HomeKit ecobee's comfort select and clear-hold button", () => {
    const allowed = displayEntityAllowlist(
      { id: "d", entities: ["climate.home"], calendars: [], doorbell: {} } as unknown as DisplayConfig,
      [],
    );
    expect([...allowed].sort()).toEqual(["button.home_clear_hold", "climate.home", "select.home_current_mode"]);
  });
});
