import { callService, type Connection, type HassEntities, type HassEntity } from "home-assistant-js-websocket";
import { isMaPlayerId, type MaPlayerState } from "../../../shared/media.js";
import type { DisplayConfig } from "../../../shared/types.js";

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
  /** A cover the admin marked as a garage door: tapping it opens the garage sheet. */
  garage: boolean;
  /** Cover position, 0 (closed) to 100 (open), when it reports one. */
  position: number | null;
  /** A cover that can stop mid-travel (supports cover.stop_cover). */
  canStop: boolean;
  /** True when stateText shows an admin-selected attribute instead of the default display. */
  customState: boolean;
}

/** Home Assistant's CoverEntityFeature.STOP. */
const COVER_STOP = 8;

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

/** Fields that best describe an object in a list attribute, such as a calendar event. */
const LABEL_KEYS = ["friendly_name", "name", "title", "summary", "message", "label", "event"];

/** Plain text for one attribute value. Lists are joined; objects show their name, or their fields. */
function plainText(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "boolean") return raw ? "True" : "False";
  if (Array.isArray(raw)) return raw.map(plainText).filter(Boolean).join(", ");
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const key = LABEL_KEYS.find((k) => typeof o[k] === "string" && o[k]);
    if (key) return String(o[key]);
    return Object.entries(o)
      .map(([k, v]) => [k.replace(/_/g, " "), plainText(v)])
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ");
  }
  return String(raw);
}

/**
 * The unit to put after a numeric attribute. Home Assistant sends attributes
 * without units, so this goes by the names its integrations use.
 */
function attributeUnit(domain: string, attr: string, a: Record<string, unknown>): string {
  // Weather entities name their units: temperature_unit, wind_speed_unit and so on.
  const own = a[`${attr}_unit`];
  if (typeof own === "string" && own) return own.startsWith("°") || own === "%" ? own : ` ${own}`;
  if (/(^|_)(battery|battery_level|percentage)$/.test(attr)) return "%";
  // Absolute humidity is a weight per volume, not a percentage.
  if (/(^|_)humidity$/.test(attr) && !attr.includes("absolute")) return "%";
  if (domain === "cover" && /^current_(tilt_)?position$/.test(attr)) return "%";
  if (/color_temp_kelvin$/.test(attr)) return " K";
  if (/(^|_)temperature$/.test(attr) || /^(target_temp_(low|high)|min_temp|max_temp)$/.test(attr)) return "°";
  return "";
}

function formatAttribute(domain: string, attr: string, a: Record<string, unknown>): string {
  const raw = a[attr];
  const numeric = typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "" && Number.isFinite(Number(raw)));
  if (numeric) {
    // HA stores light brightness as 0-255; the rest of the dashboard shows a percentage.
    if (domain === "light" && attr === "brightness") return `${Math.round((Number(raw) / 255) * 100)}%`;
    return `${raw}${attributeUnit(domain, attr, a)}`;
  }
  const text = plainText(raw);
  return text ? titleCase(text) : "—";
}

/** How long ago an ISO time was, for a tile: "Just now", "5 min ago", "3 hr ago", "2 days ago". */
export function timeAgo(iso: string | undefined, nowMs = Date.now()): string {
  const then = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(then)) return "—";
  // A tablet's clock can run behind Home Assistant's, so never go negative.
  const min = Math.floor(Math.max(0, nowMs - then) / 60_000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min} min ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

/**
 * Build a tile. `alias` is the admin-set display name; when blank the tile
 * uses Home Assistant's friendly name. `attribute`, when set, shows that
 * single attribute (or "state" or "last_changed") as the tile's state text.
 */
export function toTile(entityId: string, entity: HassEntity | undefined, alias?: string, garage = false, attribute?: string): Tile {
  const domain = entityId.split(".")[0] ?? "";
  const kind = kindFor(domain);
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const unavailable = state === "unavailable" || state === "unknown";
  const name = alias?.trim() || (a.friendly_name as string | undefined) || entityId;
  const unit = (a.unit_of_measurement as string | undefined) ?? (domain === "climate" ? "°" : "");
  const attrName = attribute?.trim() || "";

  let active = false;
  let stateText = titleCase(state);
  switch (kind) {
    case "light":
    case "toggle":
      active = state === "on";
      break;
    case "cover": {
      active = state === "open" || state === "opening";
      const pos = typeof a.current_position === "number" ? a.current_position : null;
      if (state === "open" && pos !== null && pos > 0 && pos < 100) stateText = `Open ${pos}%`;
      break;
    }
    case "lock":
      active = state === "unlocked";
      break;
    case "media": {
      active = state === "playing";
      const title = typeof a.media_title === "string" ? a.media_title : "";
      if ((state === "playing" || state === "paused") && title) stateText = state === "paused" ? `Paused · ${title}` : title;
      break;
    }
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

  const customState = Boolean(attrName);
  if (customState && !unavailable) {
    // "state" is the entity's own state; read-only tiles already show it with its unit.
    // "last_changed" isn't an attribute either: it's when the state last changed.
    if (attrName === "last_changed") stateText = timeAgo(entity?.last_changed);
    else if (attrName !== "state") stateText = formatAttribute(domain, attrName, a);
    else if (kind !== "readonly") stateText = titleCase(state);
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
    garage: garage && kind === "cover",
    position: kind === "cover" && typeof a.current_position === "number" ? a.current_position : null,
    canStop: kind === "cover" && typeof a.supported_features === "number" && (a.supported_features & COVER_STOP) !== 0,
    customState,
  };
}

/** A tile for a Music Assistant player ("ma:<player id>"), from its live state. */
export function maTile(id: string, m: MaPlayerState | undefined, alias?: string): Tile {
  const unavailable = !m || !m.available;
  const off = m?.powered === false;
  const title = m?.title ?? "";
  const stateText = unavailable
    ? "Offline"
    : off
      ? "Off"
      : m.state === "playing"
        ? title || "Playing"
        : m.state === "paused"
          ? title
            ? `Paused · ${title}`
            : "Paused"
          : "Idle";
  return {
    entityId: id,
    name: alias?.trim() || m?.name || id.slice(3),
    kind: "media",
    active: !unavailable && !off && m.state === "playing",
    stateText,
    unavailable,
    brightness: null,
    current: null,
    target: null,
    low: null,
    high: null,
    unit: "",
    domain: "media_player",
    garage: false,
    position: null,
    canStop: false,
    customState: false,
  };
}

/** The display value shown on a room-control tile. */
export function tileValue(tile: Tile, climateSuffix = ""): string {
  if (tile.customState) return tile.stateText;
  if (tile.kind === "climate" && tile.current !== null) return `${Math.round(tile.current)}°${climateSuffix}`;
  if (tile.brightness !== null) return `${tile.brightness}%`;
  return tile.stateText;
}

/** The room-control tiles for a display, in the admin's order. */
export function displayTiles(display: DisplayConfig, entities: HassEntities, maPlayers: Record<string, MaPlayerState> = {}): Tile[] {
  return display.entities.map((e) =>
    isMaPlayerId(e)
      ? maTile(e, maPlayers[e], display.entityNames[e])
      : toTile(e, entities[e], display.entityNames[e], display.garageDoors.includes(e), display.entityAttributes?.[e]),
  );
}

/**
 * Tiles whose tap opens a control sheet instead of acting: thermostats,
 * covers (blinds, shades, garage doors), and media players. Covers also get
 * quick up / stop / down buttons on the tile (see coverAction).
 */
export function opensSheet(tile: Tile): boolean {
  return tile.kind === "climate" || tile.kind === "cover" || tile.kind === "media";
}

/** A cover tile's quick buttons: open (up), stop, or close (down). */
export function coverAction(conn: Connection, tile: Tile, action: "open" | "stop" | "close") {
  if (tile.kind !== "cover" || tile.unavailable) return;
  const service = action === "open" ? "open_cover" : action === "close" ? "close_cover" : "stop_cover";
  return callService(conn, "cover", service, undefined, { entity_id: tile.entityId });
}

/**
 * The tap action for a tile. Returns nothing for read-only tiles, and for
 * tiles that open a sheet instead (see opensSheet).
 */
export function tapAction(conn: Connection, tile: Tile): Promise<unknown> | undefined {
  if (tile.unavailable || opensSheet(tile)) return;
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
