import { describe, expect, it } from "vitest";
import type { HassEntities, HassEntity } from "home-assistant-js-websocket";
import { hasLightControls, hsToWheel, kelvinToRgb, lightActions as act, readLight, wheelToHs } from "../web/src/display/light.js";

const ent = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) =>
  ({ entity_id, state, attributes }) as unknown as HassEntity;
const one = (e: HassEntity): HassEntities => ({ [e.entity_id]: e });

// A Hue colour bulb showing a colour, as Home Assistant reports it.
const hue = ent("light.living", "on", {
  supported_color_modes: ["color_temp", "xy"],
  color_mode: "xy",
  brightness: 128,
  hs_color: [30.5, 80.2],
  rgb_color: [255, 160, 50],
  min_color_temp_kelvin: 2202,
  max_color_temp_kelvin: 6535,
  color_temp_kelvin: null,
  effect_list: ["None", "candle", "fire"],
  effect: "None",
  supported_features: 44,
});

describe("reading a light's capabilities", () => {
  it("reads brightness, colour, temperature range and effects from a colour bulb", () => {
    const l = readLight("light.living", one(hue));
    expect(l).toMatchObject({
      on: true,
      brightness: 50,
      canDim: true,
      temp: { min: 2202, max: 6535 },
      kelvin: null,
      canColor: true,
      hs: [30.5, 80.2],
      canWhite: false,
      mode: "color",
      effects: ["None", "candle", "fire"],
      effect: "None",
      glow: "rgb(255 160 50)",
    });
    expect(hasLightControls(l)).toBe(true);
  });

  it("reads a tunable white bulb in colour temperature mode", () => {
    const l = readLight(
      "light.desk",
      one(ent("light.desk", "on", { supported_color_modes: ["color_temp"], color_mode: "color_temp", brightness: 255, color_temp_kelvin: 3000, min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 })),
    );
    expect(l).toMatchObject({ brightness: 100, kelvin: 3000, mode: "white", canColor: false, hs: null, effects: [] });
  });

  it("falls back to mireds on older integrations", () => {
    const l = readLight(
      "light.old",
      one(ent("light.old", "on", { supported_color_modes: ["color_temp"], color_mode: "color_temp", color_temp: 250, min_mireds: 153, max_mireds: 500 })),
    );
    expect(l.temp).toEqual({ min: 2000, max: 6536 });
    expect(l.kelvin).toBe(4000);
  });

  it("keeps the capabilities of a light that's off, without its values", () => {
    const l = readLight("light.living", one(ent("light.living", "off", { ...hue.attributes, brightness: null, hs_color: null, color_mode: null })));
    expect(l).toMatchObject({ on: false, brightness: null, hs: null, canColor: true, temp: { min: 2202, max: 6535 }, effect: null, glow: null });
  });

  it("treats on/off lights as having nothing more to control", () => {
    const l = readLight("light.porch", one(ent("light.porch", "on", { supported_color_modes: ["onoff"], color_mode: "onoff" })));
    expect(l.canDim).toBe(false);
    expect(hasLightControls(l)).toBe(false);
  });

  it("ignores effect lists unless the light says it supports effects", () => {
    const l = readLight("light.x", one(ent("light.x", "on", { supported_color_modes: ["brightness"], effect_list: ["a"], supported_features: 0 })));
    expect(l.effects).toEqual([]);
  });

  it("sees the white channel on RGBW strips", () => {
    const l = readLight("light.strip", one(ent("light.strip", "on", { supported_color_modes: ["rgbw", "white"], color_mode: "white", brightness: 10 })));
    expect(l).toMatchObject({ canWhite: true, canColor: true, temp: null, mode: "white", brightness: 4 });
  });

  it("is unavailable when the entity is missing or offline", () => {
    expect(readLight("light.gone", {}).unavailable).toBe(true);
    expect(readLight("light.x", one(ent("light.x", "unavailable"))).unavailable).toBe(true);
  });
});

describe("light actions", () => {
  it("sends the right light services", async () => {
    const calls: unknown[] = [];
    const conn = { sendMessagePromise: async (m: unknown) => void calls.push(m) } as never;
    const l = readLight("light.living", one(hue));
    await act.toggle(conn, l);
    await act.setBrightness(conn, l, 0);
    await act.setKelvin(conn, l, 9000);
    await act.setHs(conn, l, 365.4, 120);
    await act.setEffect(conn, l, "candle");
    await act.setWhite(conn, l);
    const data = (calls as { service: string; service_data?: unknown }[]).map((c) => [c.service, c.service_data]);
    expect(data).toEqual([
      ["turn_off", undefined],
      ["turn_on", { brightness_pct: 1 }],
      ["turn_on", { color_temp_kelvin: 6535 }],
      ["turn_on", { hs_color: [5, 100] }],
      ["turn_on", { effect: "candle" }],
      ["turn_on", { white: true }],
    ]);
  });
});

describe("colour wheel geometry", () => {
  it("puts red at the top, going clockwise, with white in the middle", () => {
    expect(wheelToHs(0, -100, 100)).toEqual([0, 100]);
    const [h, s] = wheelToHs(50, 0, 100);
    expect(h).toBeCloseTo(90);
    expect(s).toBeCloseTo(50);
    expect(wheelToHs(0, 0, 100)[1]).toBe(0);
    expect(wheelToHs(0, 300, 100)).toEqual([180, 100]);
  });

  it("round-trips a hue and saturation", () => {
    const p = hsToWheel(210, 60);
    const [h, s] = wheelToHs(p.x * 200, p.y * 200, 100);
    expect(h).toBeCloseTo(210);
    expect(s).toBeCloseTo(60);
  });

  it("draws warm temperatures orange and cool ones blue-white", () => {
    const [r1, , b1] = kelvinToRgb(2200);
    const [r2, , b2] = kelvinToRgb(6500);
    expect(r1).toBe(255);
    expect(b1).toBeLessThan(120);
    expect(b2).toBeGreaterThan(240);
    expect(r2).toBeGreaterThan(240);
  });
});
