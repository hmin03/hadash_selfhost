import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { doorStatus, openness, readGarageDoor } from "../web/src/display/garage.js";
import { coverAction, opensSheet, tapAction, toTile } from "../web/src/display/controls.js";
import { defaultDisplay, displayEntityAllowlist, displayWatchList } from "../shared/types.js";
import { normalizeConfig } from "../server/src/config/normalize.js";

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) =>
  ({ entity_id, state, attributes }) as unknown as HassEntity;

// A ratgdo v2.5i on ESPHome firmware, as Home Assistant reports it.
const ratgdo = (door: string, position: number, more: Record<string, string> = {}): HassEntities => ({
  "cover.ratgdov25i_door": ent("cover.ratgdov25i_door", door, {
    current_position: position,
    device_class: "garage",
    friendly_name: "ratgdov2.5i Door",
    supported_features: 15,
  }),
  "light.ratgdov25i_light": ent("light.ratgdov25i_light", more.light ?? "off"),
  "lock.ratgdov25i_lock_remotes": ent("lock.ratgdov25i_lock_remotes", more.lock ?? "unlocked"),
  "binary_sensor.ratgdov25i_obstruction": ent("binary_sensor.ratgdov25i_obstruction", more.obstruction ?? "off"),
  "binary_sensor.ratgdov25i_motion": ent("binary_sensor.ratgdov25i_motion", "on"),
  "binary_sensor.ratgdov25i_motor": ent("binary_sensor.ratgdov25i_motor", "off"),
  "sensor.ratgdov25i_openings": ent("sensor.ratgdov25i_openings", "10046.0"),
});

describe("garage door", () => {
  it("reads a ratgdo's door, light, remote lockout and sensors", () => {
    const g = readGarageDoor("cover.ratgdov25i_door", ratgdo("closed", 0, { lock: "locked", light: "on" }));
    expect(g).toMatchObject({
      state: "closed",
      position: 0,
      canStop: true,
      canSetPosition: true,
      light: { entityId: "light.ratgdov25i_light", on: true },
      remotes: { entityId: "lock.ratgdov25i_lock_remotes", locked: true },
      obstructed: false,
      motion: true,
      motorRunning: false,
      openings: 10046,
    });
    expect(doorStatus(g)).toBe("Closed");
    expect(openness(g)).toBe(0);
  });

  it("describes a moving or part-open door", () => {
    expect(doorStatus(readGarageDoor("cover.ratgdov25i_door", ratgdo("opening", 45)))).toBe("Opening 45%");
    expect(doorStatus(readGarageDoor("cover.ratgdov25i_door", ratgdo("open", 40)))).toBe("Open 40%");
    expect(doorStatus(readGarageDoor("cover.ratgdov25i_door", ratgdo("open", 100)))).toBe("Open");
  });

  it("works for a plain cover without ratgdo extras", () => {
    const g = readGarageDoor("cover.garage", { "cover.garage": ent("cover.garage", "open", { supported_features: 3 }) });
    expect(g).toMatchObject({ light: null, remotes: null, obstructed: null, canStop: false, canSetPosition: false, position: null });
    expect(openness(g)).toBe(100);
  });

  it("opens the sheet for every cover, garage door or not", () => {
    const states = ratgdo("closed", 0);
    const garage = toTile("cover.ratgdov25i_door", states["cover.ratgdov25i_door"], undefined, true);
    const shade = toTile("cover.ratgdov25i_door", states["cover.ratgdov25i_door"]);
    expect(opensSheet(garage)).toBe(true);
    expect(tapAction({} as never, garage)).toBeUndefined();
    // Every cover opens the panel; its tile has quick up / stop / down buttons.
    expect(opensSheet(shade)).toBe(true);
    expect(toTile("light.ratgdov25i_light", states["light.ratgdov25i_light"], undefined, true).garage).toBe(false);
  });

  it("lets a display control a garage door's light and remote lockout", () => {
    const display = { ...defaultDisplay("d", "D", "parent", "material"), entities: ["cover.ratgdov25i_door"], garageDoors: ["cover.ratgdov25i_door"] };
    expect([...displayEntityAllowlist(display, [])].sort()).toEqual([
      "cover.ratgdov25i_door",
      "light.ratgdov25i_light",
      "lock.ratgdov25i_lock_remotes",
    ]);
    expect([...displayEntityAllowlist({ ...display, garageDoors: [] }, [])]).toEqual(["cover.ratgdov25i_door"]);
  });

  it("subscribes a display to its garage door's sensors, sun.sun and nothing else", () => {
    const display = {
      ...defaultDisplay("d", "D", "parent", "material"),
      entities: ["cover.ratgdov25i_door", "ma:kitchen"],
      garageDoors: ["cover.ratgdov25i_door"],
      weatherEntity: "weather.home",
    };
    const rules = [{ id: "r", enabled: true, entityId: "sensor.vacuum_error", displays: ["d"] }, { id: "s", enabled: true, entityId: "sensor.other", displays: ["x"] }];
    expect(displayWatchList(display, rules as never)).toEqual([
      "binary_sensor.ratgdov25i_motion",
      "binary_sensor.ratgdov25i_motor",
      "binary_sensor.ratgdov25i_obstruction",
      "cover.ratgdov25i_door",
      "light.ratgdov25i_light",
      "lock.ratgdov25i_lock_remotes",
      "sensor.ratgdov25i_openings",
      "sensor.vacuum_error",
      "sun.sun",
      "weather.home",
    ]);
  });

  it("keeps only the display's own covers as garage doors", () => {
    const c = normalizeConfig({
      displays: [
        {
          id: "a",
          entities: ["cover.ratgdov25i_door", "light.lamp"],
          garageDoors: ["cover.ratgdov25i_door", "cover.ratgdov25i_door", "light.lamp", "cover.elsewhere", 7],
        },
      ],
    });
    expect(c.displays[0]?.garageDoors).toEqual(["cover.ratgdov25i_door"]);
  });
});

describe("cover quick buttons", () => {
  it("open, stop and close a cover from its tile, and know when it can stop", async () => {
    const calls: unknown[] = [];
    const conn = { sendMessagePromise: async (m: unknown) => void calls.push(m) } as never;
    const blind = toTile("cover.office_blind", { entity_id: "cover.office_blind", state: "open", attributes: { supported_features: 15 } } as never);
    const basic = toTile("cover.vent", { entity_id: "cover.vent", state: "closed", attributes: { supported_features: 3 } } as never);
    expect(blind.canStop).toBe(true);
    expect(basic.canStop).toBe(false);
    await coverAction(conn, blind, "open");
    await coverAction(conn, blind, "stop");
    await coverAction(conn, blind, "close");
    expect(calls.map((c) => (c as { service: string }).service)).toEqual(["open_cover", "stop_cover", "close_cover"]);
    expect(coverAction(conn, toTile("light.x", undefined), "open")).toBeUndefined();
  });
});
