import { callService, type Connection, type HassEntity } from "home-assistant-js-websocket";

/** How a room-control tile behaves, derived from the entity's domain. */
export type TileKind = "toggle" | "light" | "climate" | "cover" | "activate" | "lock" | "media" | "vacuum" | "readonly";

export interface Tile {
  entityId: string;
  name: string;
  kind: TileKind;
  /** On/open/playing/unlocked etc. */
  active: boolean;
  /** Short state text for the tile. */
  stateText: string;
  unavailable: boolean;
  /** 0-100 for dimmable lights. */
  brightness: number | null;
  /** Climate: current and target temperature. */
  current: number | null;
  target: number | null;
  /** Climate in heat/cool mode: the heat and cool setpoints. */
  low: number | null;
  high: number | null;
  unit: string;
  domain: string;
}

const TOGGLE_DOMAINS = new Set(["switch", "fan", "input_boolean", "automation", "siren", "humidifier"]);
const ACTIVATE_DOMAINS = new Set(["scene", "script", "button", "input_button"]);

const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function kindFor(domain: string): TileKind {
  if (domain === "light") return "light";
  if (TOGGLE_DOMAINS.has(domain)) return "toggle";
  if (ACTIVATE_DOMAINS.has(domain)) return "activate";
  if (domain === "climate") return "climate";
  if (domain === "cover") return "cover";
  if (domain === "lock") return "lock";
  if (domain === "media_player") return "media";
  if (domain === "vacuum") return "vacuum";
  return "readonly";
}

/**
 * Build a tile. `alias` is the admin-set display name; when blank the tile
 * uses Home Assistant's friendly name.
 */
export function toTile(entityId: string, entity: HassEntity | undefined, alias?: string): Tile {
  const domain = entityId.split(".")[0] ?? "";
  const kind = kindFor(domain);
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const unavailable = state === "unavailable" || state === "unknown";
  const name = alias?.trim() || (a.friendly_name as string | undefined) || entityId;
  const unit = (a.unit_of_measurement as string | undefined) ?? (domain === "climate" ? "°" : "");

  let active = false;
  let stateText = titleCase(state);
  switch (kind) {
    case "light":
    case "toggle":
      active = state === "on";
      break;
    case "cover":
      active = state === "open" || state === "opening";
      break;
    case "lock":
      active = state === "unlocked";
      break;
    case "media":
      active = state === "playing";
      break;
    case "vacuum":
      active = state === "cleaning";
      break;
    case "climate":
      active = state !== "off";
      break;
    case "activate":
      stateText = "";
      break;
    case "readonly":
      active = state === "on";
      stateText = unit ? `${state} ${unit}` : titleCase(state);
      break;
  }

  const brightness =
    kind === "light" && typeof a.brightness === "number" && state === "on" ? Math.round((a.brightness / 255) * 100) : null;

  return {
    entityId,
    name,
    kind,
    active,
    stateText: unavailable ? "Offline" : stateText,
    unavailable,
    brightness,
    current: typeof a.current_temperature === "number" ? a.current_temperature : null,
    target: typeof a.temperature === "number" ? a.temperature : null,
    low: typeof a.target_temp_low === "number" ? a.target_temp_low : null,
    high: typeof a.target_temp_high === "number" ? a.target_temp_high : null,
    unit,
    domain,
  };
}

/**
 * The tap action for a tile. Returns nothing for read-only tiles, and for
 * climate tiles, which open the thermostat sheet instead.
 */
export function tapAction(conn: Connection, tile: Tile): Promise<unknown> | undefined {
  if (tile.unavailable) return;
  const target = { entity_id: tile.entityId };
  switch (tile.kind) {
    case "light":
    case "toggle":
      return callService(conn, tile.domain, "toggle", undefined, target);
    case "activate":
      return callService(conn, tile.domain, tile.domain === "button" || tile.domain === "input_button" ? "press" : "turn_on", undefined, target);
    case "cover":
      return callService(conn, "cover", tile.active ? "close_cover" : "open_cover", undefined, target);
    case "lock":
      return callService(conn, "lock", tile.active ? "lock" : "unlock", undefined, target);
    case "media":
      return callService(conn, "media_player", "media_play_pause", undefined, target);
    case "vacuum":
      return callService(conn, "vacuum", tile.active ? "return_to_base" : "start", undefined, target);
    default:
      return;
  }
}

export function setBrightness(conn: Connection, tile: Tile, pct: number) {
  return callService(conn, "light", "turn_on", { brightness_pct: Math.max(1, Math.min(100, Math.round(pct))) }, { entity_id: tile.entityId });
}

export function nudgeTemperature(conn: Connection, tile: Tile, delta: number) {
  if (tile.target === null) return;
  return callService(conn, "climate", "set_temperature", { temperature: tile.target + delta }, { entity_id: tile.entityId });
}

/** Heat/cool setpoints for a climate tile in auto mode, e.g. "68–75°". */
export function rangeText(tile: Tile): string | null {
  if (tile.kind !== "climate" || tile.target !== null || tile.low === null || tile.high === null) return null;
  return `${Math.round(tile.low)}–${Math.round(tile.high)}°`;
}
