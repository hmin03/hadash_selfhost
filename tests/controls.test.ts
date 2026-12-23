import { describe, expect, it } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";
import { displayTiles, tileValue, toTile } from "../web/src/display/controls.js";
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
    expect(tile.stateText).toBe("46");
    expect(tileValue(tile, " now")).toBe("46");
  });

  it("overrides brightness on lights and formats string/boolean/missing attributes", () => {
    const lightTile = toTile("light.lamp", lamp, undefined, false, "color_temp_kelvin");
    expect(tileValue(lightTile)).toBe("2700");

    const actionTile = toTile("climate.hall", thermostat, undefined, false, "hvac_action");
    expect(tileValue(actionTile)).toBe("Heating");

    const missingTile = toTile("climate.hall", thermostat, undefined, false, "nonexistent");
    expect(tileValue(missingTile)).toBe("—");

    const stateTile = toTile("climate.hall", thermostat, undefined, false, "state");
    expect(tileValue(stateTile)).toBe("Heat");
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
