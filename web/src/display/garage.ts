import { callService, type Connection, type HassEntities } from "home-assistant-js-websocket";
import { garageCompanions } from "../../../shared/garage.js";

/** Cover features we read (Home Assistant's CoverEntityFeature bits). */
const FEATURE_SET_POSITION = 4;
const FEATURE_STOP = 8;

/** Everything the garage door sheet shows, read from Home Assistant state. */
export interface GarageDoor {
  entityId: string;
  unavailable: boolean;
  /** open, closed, opening or closing. */
  state: string;
  /** 0 (closed) to 100 (open), when the opener reports it. */
  position: number | null;
  canStop: boolean;
  canSetPosition: boolean;
  /** The opener's light, when it has one. */
  light: { entityId: string; on: boolean; unavailable: boolean } | null;
  /** ratgdo's remote lockout: when locked, wall buttons and remotes don't work. */
  remotes: { entityId: string; locked: boolean; unavailable: boolean } | null;
  obstructed: boolean | null;
  motion: boolean | null;
  motorRunning: boolean | null;
  openings: number | null;
}

const OFF = new Set(["unavailable", "unknown"]);

export function readGarageDoor(entityId: string, entities: HassEntities): GarageDoor {
  const entity = entities[entityId];
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const features = typeof a.supported_features === "number" ? a.supported_features : 0;
  const c = garageCompanions(entityId);
  const get = (id: string | undefined) => (id ? entities[id] : undefined);
  const flag = (id: string | undefined) => {
    const e = get(id);
    return e && !OFF.has(e.state) ? e.state === "on" : null;
  };
  const light = get(c?.light);
  const lock = get(c?.lockRemotes);
  const openings = get(c?.openings);
  const openingsNum = openings ? Number(openings.state) : NaN;

  return {
    entityId,
    unavailable: OFF.has(state),
    state,
    position: typeof a.current_position === "number" ? a.current_position : null,
    canStop: (features & FEATURE_STOP) !== 0,
    canSetPosition: (features & FEATURE_SET_POSITION) !== 0,
    light: light && c ? { entityId: c.light, on: light.state === "on", unavailable: OFF.has(light.state) } : null,
    remotes: lock && c ? { entityId: c.lockRemotes, locked: lock.state === "locked", unavailable: OFF.has(lock.state) } : null,
    obstructed: flag(c?.obstruction),
    motion: flag(c?.motion),
    motorRunning: flag(c?.motor),
    openings: Number.isFinite(openingsNum) ? Math.round(openingsNum) : null,
  };
}

export const isMoving = (g: GarageDoor) => g.state === "opening" || g.state === "closing";

/** "Closed", "Open", "Opening 45%", "Open 40%". */
export function doorStatus(g: GarageDoor): string {
  if (g.unavailable) return "Offline";
  const pct = g.position !== null && g.position > 0 && g.position < 100 ? ` ${g.position}%` : "";
  switch (g.state) {
    case "opening":
      return `Opening${pct}`;
    case "closing":
      return `Closing${pct}`;
    case "open":
      return `Open${pct}`;
    case "closed":
      return "Closed";
    default:
      return g.state.replace(/^\w/, (ch) => ch.toUpperCase());
  }
}

/** How open the door looks, 0–100, for the drawing. */
export function openness(g: GarageDoor): number {
  if (g.position !== null) return Math.max(0, Math.min(100, g.position));
  return g.state === "closed" || g.state === "opening" ? 0 : 100;
}

const target = (g: GarageDoor) => ({ entity_id: g.entityId });

export const garageActions = {
  open: (conn: Connection, g: GarageDoor) => callService(conn, "cover", "open_cover", undefined, target(g)),
  close: (conn: Connection, g: GarageDoor) => callService(conn, "cover", "close_cover", undefined, target(g)),
  stop: (conn: Connection, g: GarageDoor) => callService(conn, "cover", "stop_cover", undefined, target(g)),
  setPosition: (conn: Connection, g: GarageDoor, position: number) =>
    callService(conn, "cover", "set_cover_position", { position: Math.max(0, Math.min(100, Math.round(position))) }, target(g)),
  toggleLight: (conn: Connection, g: GarageDoor) =>
    g.light ? callService(conn, "light", g.light.on ? "turn_off" : "turn_on", undefined, { entity_id: g.light.entityId }) : Promise.resolve(),
  setRemotesLocked: (conn: Connection, g: GarageDoor, locked: boolean) =>
    g.remotes ? callService(conn, "lock", locked ? "lock" : "unlock", undefined, { entity_id: g.remotes.entityId }) : Promise.resolve(),
};
