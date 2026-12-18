import { describe, expect, it } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";
import { toTile } from "../web/src/display/controls.js";

const lamp = { entity_id: "light.lamp", state: "on", attributes: { friendly_name: "Lamp 1" } } as unknown as HassEntity;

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
