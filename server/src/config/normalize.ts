import {
  MAX_FILTER_PATTERNS,
  MAX_FILTER_PATTERN_LENGTH,
  patternError,
  type CalendarFilter,
} from "../../../shared/calendar.js";
import { MA_ROOM_ID_RE } from "../../../shared/media.js";
import { TRAVEL_PROVIDERS, WAZE_REGIONS } from "../../../shared/travel.js";
import {
  ALERT_REPEATS,
  ALERT_SOUNDS,
  MATERIAL_GRADIENTS,
  defaultConfig,
  defaultDisplay,
  type AlertOperator,
  type AlertRule,
  type AlertSeverity,
  type AppConfig,
  type DisplayConfig,
  type DisplayKind,
  type ThemeMode,
  type UptimeKumaWatch,
} from "../../../shared/types.js";

/**
 * Coerce untrusted JSON (from disk or the admin API) into a valid AppConfig.
 * Unknown fields are dropped and missing ones fall back to defaults.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v.trim() : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const num = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(Boolean))] : [];
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T =>
  options.includes(v as T) ? (v as T) : fallback;

const KINDS = ["kid", "parent", "frame", "hub", "generic"] as const satisfies readonly DisplayKind[];
const MODES = ["auto", "light", "dark"] as const satisfies readonly ThemeMode[];
const OPERATORS = ["eq", "neq", "in", "not_in", "gt", "lt", "unavailable"] as const satisfies readonly AlertOperator[];
const SEVERITIES = ["info", "warning", "critical"] as const satisfies readonly AlertSeverity[];

export const DISPLAY_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ENTITY_ID_RE = /^[a-z_]+\.[a-z0-9_]+$/;

const entityList = (v: unknown) => strList(v).filter((e) => ENTITY_ID_RE.test(e));
const entity = (v: unknown) => {
  const s = str(v);
  return ENTITY_ID_RE.test(s) ? s : "";
};

export const MAX_ENTITY_NAME = 60;
export const MAX_ENTITY_ATTRIBUTE = 80;
export const MAX_DISPLAY_TITLE = 60;

/** One line of text, whitespace collapsed and length capped. */
const label = (v: unknown, max: number) => str(v).replace(/\s+/g, " ").slice(0, max).trim();

/** Longest calendar or task look-ahead, in days. */
export const MAX_LOOKAHEAD_DAYS = 30;

/** Keep aliases only for the display's own entities, trimmed and non-blank. */
function entityNames(v: unknown, entities: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v)) return out;
  for (const id of entities) {
    const name = label(v[id], MAX_ENTITY_NAME);
    if (name) out[id] = name;
  }
  return out;
}

/** Keep attribute overrides only for the display's own HA entities, trimmed and non-blank. */
function entityAttributes(v: unknown, entities: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObj(v)) return out;
  for (const id of entities) {
    if (!ENTITY_ID_RE.test(id)) continue;
    const attr = label(v[id], MAX_ENTITY_ATTRIBUTE);
    if (attr) out[id] = attr;
  }
  return out;
}

/** A list of usable filter patterns: trimmed, de-duplicated and capped. */
function patternList(v: unknown): string[] {
  return strList(v)
    .filter((p) => p.length <= MAX_FILTER_PATTERN_LENGTH && !patternError(p))
    .slice(0, MAX_FILTER_PATTERNS);
}

/** Keep filters only for the display's own calendars, and only non-empty ones. */
function calendarFilters(v: unknown, calendars: string[]): Record<string, CalendarFilter> {
  const out: Record<string, CalendarFilter> = {};
  if (!isObj(v)) return out;
  for (const id of calendars) {
    const f = isObj(v[id]) ? v[id] : {};
    const filter = { allow: patternList(f.allow), block: patternList(f.block) };
    if (filter.allow.length || filter.block.length) out[id] = filter;
  }
  return out;
}

/** Strip a trailing slash so URL joins are predictable. Only http(s) is accepted. */
export function normalizeUrl(v: unknown): string {
  const s = str(v).replace(/\/+$/, "");
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s : "";
  } catch {
    return "";
  }
}

/**
 * Before version 2, admin showed the light/dark setting only for parent and
 * generic displays, so kid and frame displays carry a "light" they never
 * chose. Those start from their theme's original look instead.
 */
function legacyMode(kind: DisplayKind, stored: ThemeMode, base: ThemeMode): ThemeMode {
  return kind === "kid" || kind === "frame" ? base : stored;
}

function normalizeDisplay(v: unknown, legacy: boolean): DisplayConfig | null {
  if (!isObj(v)) return null;
  const id = str(v.id);
  if (!DISPLAY_ID_RE.test(id)) return null;
  const kind = oneOf(v.kind, KINDS, "generic");
  // The ThinkSmart View briefly had its own "hub" theme; it now uses Material like the parent tablets.
  const theme = str(v.theme) === "hub" ? "material" : str(v.theme);
  const base = defaultDisplay(id, str(v.name, id) || id, kind, theme || "default");
  const doorbell = isObj(v.doorbell) ? v.doorbell : {};
  const schedule = isObj(v.themeSchedule) ? v.themeSchedule : {};
  const isProjectId = (p: unknown): p is number => typeof p === "number" && Number.isInteger(p) && p > 0;
  // Older configs held a single project in vikunjaProjectId.
  const projectIds = Array.isArray(v.vikunjaProjectIds) ? v.vikunjaProjectIds : [v.vikunjaProjectId];
  // Room controls are HA entities or Music Assistant players ("ma:<player id>").
  const calendars = entityList(v.calendars).filter((e) => e.startsWith("calendar."));
  const entities = [...new Set(strList(v.entities).filter((e) => ENTITY_ID_RE.test(e) || MA_ROOM_ID_RE.test(e)))];
  return {
    ...base,
    title: label(v.title, MAX_DISPLAY_TITLE),
    areaId: str(v.areaId),
    entities,
    entityNames: entityNames(v.entityNames, entities),
    entityAttributes: entityAttributes(v.entityAttributes, entities),
    garageDoors: [...new Set(entityList(v.garageDoors))].filter((e) => e.startsWith("cover.") && entities.includes(e)),
    calendars,
    calendarFilters: calendarFilters(v.calendarFilters, calendars),
    calendarTravel: entityList(v.calendarTravel).filter((e) => calendars.includes(e)),
    showEventLocation: bool(v.showEventLocation, base.showEventLocation),
    calendarDays: Math.min(MAX_LOOKAHEAD_DAYS, Math.max(1, Math.round(num(v.calendarDays, base.calendarDays)))),
    weatherEntity: entity(v.weatherEntity),
    showHourly: bool(v.showHourly, base.showHourly),
    weatherAlertsEntity: entity(v.weatherAlertsEntity),
    vikunjaProjectIds: [...new Set(projectIds.filter(isProjectId))].slice(0, 50),
    taskDays: Math.min(MAX_LOOKAHEAD_DAYS, Math.max(0, Math.round(num(v.taskDays, base.taskDays)))),
    showUndatedTasks: bool(v.showUndatedTasks, base.showUndatedTasks),
    doorbell: {
      enabled: bool(doorbell.enabled, base.doorbell.enabled),
      persistent: bool(doorbell.persistent, base.doorbell.persistent),
      stream: str(doorbell.stream),
      format: oneOf(doorbell.format, ["mjpeg", "mse"] as const, "mjpeg"),
      personEntity: entity(doorbell.personEntity),
      timeoutSec: Math.min(600, Math.max(5, Math.round(num(doorbell.timeoutSec, 30)))),
    },
    themeSchedule: {
      mode: legacy
        ? legacyMode(kind, oneOf(schedule.mode, MODES, base.themeSchedule.mode), base.themeSchedule.mode)
        : oneOf(schedule.mode, MODES, base.themeSchedule.mode),
      offsetMin: Math.min(240, Math.max(-240, Math.round(num(schedule.offsetMin, 0)))),
    },
    gradient: oneOf(v.gradient, MATERIAL_GRADIENTS, base.gradient),
    musicAssistantToken: str(v.musicAssistantToken).trim(),
    vikunjaToken: str(v.vikunjaToken).trim(),
  };
}

export const MAX_RULE_MONITORS = 500;

function uptimeKumaWatch(v: unknown): UptimeKumaWatch | null {
  if (!isObj(v)) return null;
  const monitors = (Array.isArray(v.monitors) ? v.monitors : [])
    .filter(isObj)
    .map((m) => ({ id: str(m.id).slice(0, 40), name: label(m.name, 200) }))
    .filter((m) => m.name)
    .slice(0, MAX_RULE_MONITORS);
  return {
    allMonitors: bool(v.allMonitors, true),
    monitors,
    alertUnreachable: bool(v.alertUnreachable, true),
  };
}

function normalizeRule(v: unknown, displayIds: Set<string>): AlertRule | null {
  if (!isObj(v)) return null;
  const id = str(v.id);
  if (!id || id.length > 64) return null;
  const uptimeKuma = uptimeKumaWatch(v.uptimeKuma);
  return {
    id,
    name: str(v.name),
    enabled: bool(v.enabled, true),
    uptimeKuma,
    entityId: uptimeKuma ? "" : entity(v.entityId),
    attribute: str(v.attribute),
    operator: oneOf(v.operator, OPERATORS, "eq"),
    value: str(v.value),
    message: str(v.message),
    severity: oneOf(v.severity, SEVERITIES, "warning"),
    sound: oneOf(v.sound, ALERT_SOUNDS, "none"),
    repeatSec: (ALERT_REPEATS as readonly number[]).includes(v.repeatSec as number) ? (v.repeatSec as number) : 0,
    volume: Math.min(100, Math.max(0, Math.round(num(v.volume, 80)))),
    displays: strList(v.displays).filter((d) => displayIds.has(d)),
  };
}

export function normalizeConfig(input: unknown): AppConfig {
  const defaults = defaultConfig();
  if (!isObj(input)) return defaults;
  const c = isObj(input.connections) ? input.connections : {};
  const ha = isObj(c.ha) ? c.ha : {};
  const vikunja = isObj(c.vikunja) ? c.vikunja : {};
  const go2rtc = isObj(c.go2rtc) ? c.go2rtc : {};
  const immich = isObj(c.immichKiosk) ? c.immichKiosk : {};
  const carto = isObj(c.carto) ? c.carto : {};
  const kuma = isObj(c.uptimeKuma) ? c.uptimeKuma : {};
  const travel = isObj(c.travel) ? c.travel : {};
  const ma = isObj(c.musicAssistant) ? c.musicAssistant : {};

  const displays: DisplayConfig[] = [];
  const seen = new Set<string>();
  const rawDisplays = Array.isArray(input.displays) ? input.displays : defaults.displays;
  const legacy = input.version !== 2;
  for (const d of rawDisplays) {
    const nd = normalizeDisplay(d, legacy);
    if (nd && !seen.has(nd.id)) {
      seen.add(nd.id);
      displays.push(nd);
    }
  }

  // Vikunja tokens used to be one shared connection token. Hand it to each
  // display that shows tasks and has no token of its own, so nothing stops working.
  const sharedVikunjaToken = str(vikunja.token).trim();
  if (sharedVikunjaToken) {
    for (const d of displays) if (d.vikunjaProjectIds.length > 0 && !d.vikunjaToken) d.vikunjaToken = sharedVikunjaToken;
  }

  const rules: AlertRule[] = [];
  const seenRules = new Set<string>();
  for (const r of Array.isArray(input.alertRules) ? input.alertRules : []) {
    const nr = normalizeRule(r, seen);
    if (nr && !seenRules.has(nr.id)) {
      seenRules.add(nr.id);
      rules.push(nr);
    }
  }

  return {
    version: 2,
    connections: {
      ha: { url: normalizeUrl(ha.url), token: str(ha.token) },
      musicAssistant: { url: normalizeUrl(ma.url) },
      vikunja: { url: normalizeUrl(vikunja.url) },
      go2rtc: { url: normalizeUrl(go2rtc.url) },
      immichKiosk: { url: normalizeUrl(immich.url) },
      carto: { apiKey: str(carto.apiKey).trim() },
      uptimeKuma: { url: normalizeUrl(kuma.url), apiKey: str(kuma.apiKey) },
      travel: {
        provider: oneOf(travel.provider, TRAVEL_PROVIDERS, defaults.connections.travel.provider),
        googleApiKey: str(travel.googleApiKey),
        wazeRegion: oneOf(travel.wazeRegion, WAZE_REGIONS, defaults.connections.travel.wazeRegion),
      },
    },
    displays,
    alertRules: rules,
  };
}
