import { callService, type Connection, type HassEntities } from "home-assistant-js-websocket";

/** Home Assistant's LightEntityFeature.EFFECT. */
const FEATURE_EFFECT = 4;

const COLOR_MODES = new Set(["hs", "xy", "rgb", "rgbw", "rgbww"]);
const OFF = new Set(["unavailable", "unknown"]);

/** What the light sheet can show and change, read from the light's own capabilities. */
export interface Light {
  entityId: string;
  unavailable: boolean;
  on: boolean;
  /** 0-100 while on; null when off or the light can't dim. */
  brightness: number | null;
  canDim: boolean;
  /** Colour temperature range in kelvin, when the light has tunable white. */
  temp: { min: number; max: number } | null;
  /** The current colour temperature, while the light is in colour temperature mode. */
  kelvin: number | null;
  canColor: boolean;
  /** Hue (0-360) and saturation (0-100), while the light shows a colour. */
  hs: [number, number] | null;
  /** The light has a separate pure-white channel (the "white" colour mode). */
  canWhite: boolean;
  /** "white" (temperature or the white channel), "color", or null for plain lights. */
  mode: "white" | "color" | null;
  effects: string[];
  effect: string | null;
  /** The light's colour right now, for the sheet's glow: "rgb(r g b)". */
  glow: string | null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const mireds = (v: unknown) => {
  const m = num(v);
  return m && m > 0 ? Math.round(1_000_000 / m) : null;
};

export function readLight(entityId: string, entities: HassEntities): Light {
  const entity = entities[entityId];
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const on = state === "on";
  const modes: string[] = Array.isArray(a.supported_color_modes) ? (a.supported_color_modes as string[]) : [];
  const features = num(a.supported_features) ?? 0;
  // Older integrations report brightness without listing colour modes.
  const canDim = modes.some((m) => m !== "onoff") || (modes.length === 0 && num(a.brightness) !== null);
  const canTemp = modes.includes("color_temp");
  const canColor = modes.some((m) => COLOR_MODES.has(m));
  const canWhite = modes.includes("white");

  // Kelvin attributes since HA 2022.11; fall back to mireds (min mireds is the coolest, so the max kelvin).
  const min = num(a.min_color_temp_kelvin) ?? mireds(a.max_mireds);
  const max = num(a.max_color_temp_kelvin) ?? mireds(a.min_mireds);
  const temp = canTemp && min !== null && max !== null && max > min ? { min, max } : null;

  const colorMode = typeof a.color_mode === "string" ? a.color_mode : null;
  const mode: Light["mode"] =
    colorMode && COLOR_MODES.has(colorMode) ? "color" : colorMode === "color_temp" || colorMode === "white" ? "white" : null;
  const hsRaw = Array.isArray(a.hs_color) ? (a.hs_color as unknown[]) : null;
  const hs = on && mode === "color" && hsRaw && num(hsRaw[0]) !== null && num(hsRaw[1]) !== null ? ([num(hsRaw[0])!, num(hsRaw[1])!] as [number, number]) : null;
  const rgb = Array.isArray(a.rgb_color) ? (a.rgb_color as number[]) : null;

  const effects = (features & FEATURE_EFFECT) !== 0 && Array.isArray(a.effect_list) ? (a.effect_list as unknown[]).filter((e): e is string => typeof e === "string") : [];

  return {
    entityId,
    unavailable: OFF.has(state),
    on,
    brightness: on && canDim && num(a.brightness) !== null ? Math.max(1, Math.round((num(a.brightness)! / 255) * 100)) : null,
    canDim,
    temp,
    kelvin: on && colorMode === "color_temp" ? (num(a.color_temp_kelvin) ?? mireds(a.color_temp)) : null,
    canColor,
    hs,
    canWhite,
    mode,
    effects,
    effect: on && typeof a.effect === "string" && effects.includes(a.effect) ? a.effect : null,
    glow: on && rgb && rgb.length >= 3 ? `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})` : null,
  };
}

/** True when the light has anything beyond on/off worth a sheet. */
export function hasLightControls(l: Light): boolean {
  return l.canDim || l.temp !== null || l.canColor || l.effects.length > 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const lightActions = {
  toggle: (conn: Connection, l: Light) => callService(conn, "light", l.on ? "turn_off" : "turn_on", undefined, { entity_id: l.entityId }),
  setBrightness: (conn: Connection, l: Light, pct: number) =>
    callService(conn, "light", "turn_on", { brightness_pct: clamp(Math.round(pct), 1, 100) }, { entity_id: l.entityId }),
  setKelvin: (conn: Connection, l: Light, kelvin: number) =>
    callService(conn, "light", "turn_on", { color_temp_kelvin: Math.round(l.temp ? clamp(kelvin, l.temp.min, l.temp.max) : kelvin) }, { entity_id: l.entityId }),
  setHs: (conn: Connection, l: Light, hue: number, sat: number) =>
    callService(conn, "light", "turn_on", { hs_color: [Math.round(((hue % 360) + 360) % 360), Math.round(clamp(sat, 0, 100))] }, { entity_id: l.entityId }),
  setWhite: (conn: Connection, l: Light) => callService(conn, "light", "turn_on", { white: true }, { entity_id: l.entityId }),
  setEffect: (conn: Connection, l: Light, effect: string) => callService(conn, "light", "turn_on", { effect }, { entity_id: l.entityId }),
};

/** An approximate sRGB colour for a colour temperature, for drawing the slider and swatches. */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  // Tanner Helland's fit of the blackbody curve.
  const t = clamp(kelvin, 1000, 40000) / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  return [r, g, b].map((v) => Math.round(clamp(v, 0, 255))) as [number, number, number];
}

/** Hue/saturation to a CSS colour at full value. */
export function hsCss(hue: number, sat: number): string {
  return `hsl(${Math.round(hue)} 100% ${Math.round(100 - sat / 2)}%)`;
}

/** A pointer position on the colour wheel to hue (clockwise from the top, red at 0) and saturation (centre 0, rim 100). */
export function wheelToHs(dx: number, dy: number, radius: number): [number, number] {
  const hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const sat = clamp((Math.hypot(dx, dy) / radius) * 100, 0, 100);
  return [hue, sat];
}

/** Where a hue and saturation sit on the wheel, as fractions of its size from the centre (-0.5 to 0.5). */
export function hsToWheel(hue: number, sat: number): { x: number; y: number } {
  const rad = (hue * Math.PI) / 180;
  const r = (clamp(sat, 0, 100) / 100) * 0.5;
  return { x: Math.sin(rad) * r, y: -Math.cos(rad) * r };
}
