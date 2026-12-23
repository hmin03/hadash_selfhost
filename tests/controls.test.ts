import { describe, expect, it } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";
import { displayTiles, tileValue, timeAgo, toTile } from "../web/src/display/controls.js";
import { defaultDisplay } from "../shared/types.js";

const lamp = {
  entity_id: "light.lamp",
  state: "on",
  attributes: { friendly_name: "Lamp 1", brightness: 128, color_temp_kelvin: 2700 },
} as unknown as HassEntity;

const thermostat = {
  entity_id: "climate.hall",
  state: "heat",
  attributes: { friendly_name: "Hallway", current_temperature: 70, current_humidity: 46, hvac_action: "heating" },
} as unknown as HassEntity;

describe("control tile names", () => {
  it("uses the admin alias when set", () => {
    expect(toTile("light.lamp", lamp, "Night light").name).toBe("Night light");
  });

  it("falls back to the friendly name, then the entity id", () => {
    expect(toTile("light.lamp", lamp, "  ").name).toBe("Lamp 1");
    expect(toTile("light.lamp", lamp).name).toBe("Lamp 1");
    expect(toTile("light.gone", undefined).name).toBe("light.gone");
  });
});

describe("control tile attributes", () => {
  it("displays a selected attribute instead of the default state", () => {
    const tile = toTile("climate.hall", thermostat, undefined, false, "current_humidity");
    expect(tile.customState).toBe(true);
    expect(tile.stateText).toBe("46%");
    expect(tileValue(tile, " now")).toBe("46%");
  });

  it("overrides brightness on lights and formats string/boolean/missing attributes", () => {
    const lightTile = toTile("light.lamp", lamp, undefined, false, "color_temp_kelvin");
    expect(tileValue(lightTile)).toBe("2700 K");

    const actionTile = toTile("climate.hall", thermostat, undefined, false, "hvac_action");
    expect(tileValue(actionTile)).toBe("Heating");

    const missingTile = toTile("climate.hall", thermostat, undefined, false, "nonexistent");
    expect(tileValue(missingTile)).toBe("—");

    const stateTile = toTile("climate.hall", thermostat, undefined, false, "state");
    expect(tileValue(stateTile)).toBe("Heat");
  });

  const value = (entity_id: string, state: string, attributes: Record<string, unknown>, attr: string) =>
    tileValue(toTile(entity_id, { entity_id, state, attributes } as unknown as HassEntity, undefined, false, attr));

  it("adds units to numeric attributes", () => {
    expect(value("light.lamp", "on", { brightness: 128 }, "brightness")).toBe("50%");
    expect(value("vacuum.robo", "docked", { battery_level: 62 }, "battery_level")).toBe("62%");
    expect(value("lock.door", "locked", { battery: "84" }, "battery")).toBe("84%");
    expect(value("climate.hall", "heat", { current_temperature: 71.6 }, "current_temperature")).toBe("71.6°");
    expect(value("cover.blind", "open", { current_position: 40 }, "current_position")).toBe("40%");
    expect(value("weather.home", "sunny", { wind_speed: 7, wind_speed_unit: "mph" }, "wind_speed")).toBe("7 mph");
    expect(value("weather.home", "sunny", { temperature: 58, temperature_unit: "°F" }, "temperature")).toBe("58°F");
    expect(value("sensor.x", "1", { absolute_humidity: 9 }, "absolute_humidity")).toBe("9");
    expect(value("sensor.x", "1", { battery_voltage: 3 }, "battery_voltage")).toBe("3");
  });

  it("keeps a sensor's unit when showing its state", () => {
    expect(value("sensor.outdoor", "58.4", { unit_of_measurement: "°F" }, "state")).toBe("58.4 °F");
  });

  it("shows how long ago the state last changed", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const ago = (sec: number) => timeAgo(new Date(now - sec * 1000).toISOString(), now);
    expect(ago(-30)).toBe("Just now");
    expect(ago(59)).toBe("Just now");
    expect(ago(60)).toBe("1 min ago");
    expect(ago(59 * 60)).toBe("59 min ago");
    expect(ago(60 * 60)).toBe("1 hr ago");
    expect(ago(24 * 3600)).toBe("1 day ago");
    expect(ago(49 * 3600)).toBe("2 days ago");
    expect(timeAgo(undefined, now)).toBe("—");

    const door = { ...lamp, last_changed: new Date(Date.now() - 5 * 60_000 - 1000).toISOString() } as HassEntity;
    expect(tileValue(toTile("light.lamp", door, undefined, false, "last_changed"))).toBe("5 min ago");
  });

  it("shows lists and objects as readable text", () => {
    expect(value("sensor.trash", "2", { events: [{ summary: "Recycling" }, { summary: "Trash" }] }, "events")).toBe("Recycling, Trash");
    expect(value("sensor.trash", "2", { next: { bin_type: "blue", days: 2 } }, "next")).toBe("Bin type: blue, days: 2");
    expect(value("light.lamp", "on", { rgb_color: [255, 120, 0] }, "rgb_color")).toBe("255, 120, 0");
    expect(value("sensor.trash", "2", { events: [] }, "events")).toBe("—");
  });

  it("still shows Offline when the entity is unavailable", () => {
    const offline = { entity_id: "sensor.x", state: "unavailable", attributes: { battery: 50 } } as unknown as HassEntity;
    const tile = toTile("sensor.x", offline, undefined, false, "battery");
    expect(tile.unavailable).toBe(true);
    expect(tileValue(tile)).toBe("Offline");
  });

  it("passes entityAttributes from DisplayConfig in displayTiles", () => {
    const display = {
      ...defaultDisplay("parentS", "ParentS", "parent", "material"),
      entities: ["climate.hall", "light.lamp"],
      entityAttributes: { "climate.hall": "hvac_action" },
    };
    const tiles = displayTiles(display, { "climate.hall": thermostat, "light.lamp": lamp });
    expect(tileValue(tiles[0]!)).toBe("Heating");
    expect(tileValue(tiles[1]!)).toBe("50%");
  });
});
