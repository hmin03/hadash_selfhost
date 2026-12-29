/**
 * Configuration shared by the server, the admin page and the dashboards.
 *
 * Secrets (tokens) live only on the server. The admin API returns them as
 * SECRET_MASK when set, and the public display API never returns them.
 */

import { garageCompanions } from "./garage.js";
import { thermostatCompanions } from "./thermostat.js";
import type { CalendarFilter } from "./calendar.js";
import type { TravelProvider, WazeRegion } from "./travel.js";

export const SECRET_MASK = "__hadash_secret_set__";

/**
 * What a display is. "hub" is a small landscape smart display such as the
 * Lenovo ThinkSmart View: the Material theme with weather, room controls,
 * the doorbell pop-up and alerts only.
 */
export type DisplayKind = "kid" | "parent" | "frame" | "hub" | "generic";

export type ThemeMode = "auto" | "light" | "dark";

export interface HaConnection {
  /** Base URL of Home Assistant, e.g. http://192.168.1.10:8123 */
  url: string;
  /** Long-lived access token. */
  token: string;
}

export interface VikunjaConnection {
  /**
   * Base URL of Vikunja, e.g. http://192.168.1.10:3456.
   * Each display has its own API token (DisplayConfig.vikunjaToken).
   */
  url: string;
}

export interface Go2rtcConnection {
  /** Base URL of Frigate's go2rtc API, e.g. http://192.168.1.10:1984 */
  url: string;
}

export interface ImmichKioskConnection {
  /** URL of the Immich Kiosk page to show on the Frame TV. */
  url: string;
}

export interface CartoConnection {
  /**
   * CARTO basemaps API key (carto.com/basemaps/apikey), used for the Frame
   * TV radar's base map. The server adds it to tile requests, so it never
   * reaches the displays.
   */
  apiKey: string;
}

export interface MusicAssistantConnection {
  /**
   * Base URL of the Music Assistant server, e.g. http://192.168.1.10:8095.
   * Each display has its own token (DisplayConfig.musicAssistantToken).
   */
  url: string;
}

export interface UptimeKumaConnection {
  /** Base URL of Uptime Kuma, e.g. http://192.168.1.10:3001 */
  url: string;
  /** API key from Uptime Kuma's settings. Blank only when its login is turned off. */
  apiKey: string;
}

export interface TravelConnection {
  /** Who works out drive times for calendar events. Waze goes through Home Assistant and needs no key. */
  provider: TravelProvider;
  /** Google Maps Platform key with the Routes API enabled. */
  googleApiKey: string;
  wazeRegion: WazeRegion;
}

export interface Connections {
  ha: HaConnection;
  musicAssistant: MusicAssistantConnection;
  vikunja: VikunjaConnection;
  go2rtc: Go2rtcConnection;
  immichKiosk: ImmichKioskConnection;
  carto: CartoConnection;
  uptimeKuma: UptimeKumaConnection;
  travel: TravelConnection;
}

export interface DoorbellSettings {
  /** Pop up the camera when a person is detected. */
  enabled: boolean;
  /** Always show a small live camera view (used by the Frame TV). */
  persistent: boolean;
  /** go2rtc stream name for the doorbell camera. */
  stream: string;
  /**
   * How the browser plays it: "mjpeg" passes go2rtc's MJPEG stream through
   * (best for MJPEG cameras, no H.264 decoding); "mse" plays H.264/H.265.
   */
  format: "mjpeg" | "mse";
  /** HA entity that turns on when a person is detected, e.g. binary_sensor.doorbell_person_occupancy */
  personEntity: string;
  /** Seconds the pop-up stays open after detection ends. */
  timeoutSec: number;
}

/** Gradient looks for the Material theme. "aurora" is the original; "off" is flat Material 3. */
export const MATERIAL_GRADIENTS = ["aurora", "ocean", "sunset", "forest", "off"] as const;
export type MaterialGradient = (typeof MATERIAL_GRADIENTS)[number];

export interface ThemeSchedule {
  mode: ThemeMode;
  /** Minutes relative to sunset/sunrise. Negative = switch earlier. */
  offsetMin: number;
}

export interface DisplayConfig {
  /** URL-safe id, used in /d/<id>. */
  id: string;
  name: string;
  /**
   * Title shown at the top of the dashboard. Blank means the theme's own
   * default (usually the display name; the Frame TV shows none).
   */
  title: string;
  kind: DisplayKind;
  /** Theme id, e.g. "cats", "rpg", "beetle", "material". */
  theme: string;
  /** HA area id this display lives in. */
  areaId: string;
  /** Entities shown as room controls, in order. */
  entities: string[];
  /**
   * Display names for room controls, keyed by entity id. Blank or missing
   * means the dashboard shows Home Assistant's friendly name.
   */
  entityNames: Record<string, string>;
  /**
   * Optional Home Assistant attribute name to display as a room-control
   * tile's value instead of the entity's default state text, keyed by entity id.
   */
  entityAttributes: Record<string, string>;
  /**
   * Room-control covers that are garage doors. Tapping one opens garage door
   * controls (laid out for a ratgdo) instead of toggling it.
   */
  garageDoors: string[];
  /** calendar.* entities shown on this display. */
  calendars: string[];
  /** Allow and block lists for event titles, keyed by calendar entity id. */
  calendarFilters: Record<string, CalendarFilter>;
  /** Calendars whose events show the drive time to their location, from 2 hours before they start. */
  calendarTravel: string[];
  /** Show each event's location under its title in the calendar list. */
  showEventLocation: boolean;
  /** How many days of events the calendar looks ahead, today included (1–30). */
  calendarDays: number;
  /** weather.* entity. */
  weatherEntity: string;
  /** Show the next few hours' forecast with the weather. */
  showHourly: boolean;
  /** Sensor holding weather alerts (e.g. NWS alerts integration). */
  weatherAlertsEntity: string;
  /** Vikunja projects whose tasks this display shows, in the order chosen. Empty for no task list. */
  vikunjaProjectIds: number[];
  /**
   * Show open tasks due within this many days, today and overdue included.
   * 0 shows every open task.
   */
  taskDays: number;
  /** With a task look-ahead, also show open tasks that have no due date. */
  showUndatedTasks: boolean;
  doorbell: DoorbellSettings;
  themeSchedule: ThemeSchedule;
  /** Gradient look, used by the Material theme. */
  gradient: MaterialGradient;
  /**
   * This display's long-lived Music Assistant token, from Music Assistant's
   * settings. A secret: the admin API masks it and the public display API
   * leaves it out.
   */
  musicAssistantToken: string;
  /**
   * This display's Vikunja API token. A secret: the admin API masks it and
   * the public display API leaves it out.
   */
  vikunjaToken: string;
}

export type AlertOperator =
  | "eq"
  | "neq"
  | "in"
  | "not_in"
  | "gt"
  | "lt"
  | "unavailable";

export type AlertSeverity = "info" | "warning" | "critical";

/** Built-in alert sounds. They are synthesized in the browser, so no audio files ship. */
export const ALERT_SOUNDS = [
  "none",
  "chime",
  "ding_dong",
  "bell",
  "marimba",
  "beep",
  "triple_beep",
  "sonar",
  "alarm",
  "siren",
  "klaxon",
] as const;
export type AlertSound = (typeof ALERT_SOUNDS)[number];

/** How often a sounding alert plays again while active, in seconds. 0 plays it once. */
export const ALERT_REPEATS = [0, 15, 30, 60, 300] as const;

/** The sound a rule gets when it is switched to Critical without one. */
export const DEFAULT_CRITICAL_SOUND: AlertSound = "alarm";

export interface UptimeKumaMonitorRef {
  /** Uptime Kuma's monitor id. Blank from version 1.x, which doesn't report it. */
  id: string;
  name: string;
}

export interface UptimeKumaWatch {
  /** Every monitor, including ones added later. Otherwise only `monitors`. */
  allMonitors: boolean;
  monitors: UptimeKumaMonitorRef[];
  /** Also alert when Uptime Kuma itself stops answering. */
  alertUnreachable: boolean;
}

export interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  /**
   * Set on rules that alert when Uptime Kuma monitors go down. They don't use
   * entityId, attribute, operator or value. Null on Home Assistant rules.
   */
  uptimeKuma: UptimeKumaWatch | null;
  entityId: string;
  /** Compare an attribute instead of the state, when set. */
  attribute: string;
  operator: AlertOperator;
  /** Comparison value. For in/not_in, a comma-separated list. */
  value: string;
  /** Message; supports {name}, {state} and (Home Assistant rules) {entity_id} placeholders. */
  message: string;
  severity: AlertSeverity;
  /** Played when the alert comes on. "none" is silent. */
  sound: AlertSound;
  /** Replay every this many seconds until it clears or someone taps Silence. 0 plays once. */
  repeatSec: number;
  /** 0 to 100. */
  volume: number;
  /** Display ids that show this alert. */
  displays: string[];
}

export interface AppConfig {
  /** 2: every display has its own light/dark setting (see defaultThemeMode). */
  version: 2;
  connections: Connections;
  displays: DisplayConfig[];
  alertRules: AlertRule[];
}

/** What a dashboard receives from /api/displays/:id (no secrets). */
export interface PublicDisplayConfig {
  display: DisplayConfig;
  alertRules: AlertRule[];
  immichKioskUrl: string;
  hasVikunja: boolean;
  hasGo2rtc: boolean;
  /** A CARTO key is saved, so base map tiles come from /api/tiles/carto. */
  hasCartoKey: boolean;
  /** Music Assistant's URL and this display's token are saved. */
  hasMusicAssistant: boolean;
}

/** The dashboard's title: the admin-set title, or the theme's default when blank. */
export function dashboardTitle(display: DisplayConfig, fallback: string): string {
  return display.title.trim() || fallback;
}

/** Entities that a display may control or read through the HA proxy. */
export function displayEntityAllowlist(
  display: DisplayConfig,
  rules: AlertRule[],
): Set<string> {
  const ids = new Set<string>();
  for (const e of display.entities) {
    ids.add(e);
    // An ecobee added through HomeKit Device sets its comfort setting and
    // resumes its schedule through these, so its controls need them too.
    const extra = thermostatCompanions(e);
    if (extra) ids.add(extra.comfortSelect).add(extra.clearHold);
  }
  // A ratgdo's light and remote lockout are separate entities on its device.
  for (const g of display.garageDoors ?? []) {
    const extra = display.entities.includes(g) ? garageCompanions(g) : null;
    if (extra) ids.add(extra.light).add(extra.lockRemotes);
  }
  for (const c of display.calendars) ids.add(c);
  if (display.weatherEntity) ids.add(display.weatherEntity);
  if (display.weatherAlertsEntity) ids.add(display.weatherAlertsEntity);
  if (display.doorbell.personEntity) ids.add(display.doorbell.personEntity);
  for (const r of rules) {
    if (r.displays.includes(display.id) && r.entityId) ids.add(r.entityId);
  }
  return ids;
}

/**
 * Entities a display's HA subscription delivers: everything it may control,
 * plus what it only reads (sun.sun for night and light/dark, a ratgdo's
 * sensors for the garage sheet). The proxy limits subscribe_entities to
 * these, so a house full of chatty sensors doesn't wake every tablet.
 */
export function displayWatchList(display: DisplayConfig, rules: AlertRule[]): string[] {
  const ids = displayEntityAllowlist(display, rules);
  ids.add("sun.sun");
  for (const g of display.garageDoors ?? []) {
    const extra = display.entities.includes(g) ? garageCompanions(g) : null;
    if (extra) ids.add(extra.obstruction).add(extra.motion).add(extra.motor).add(extra.openings);
  }
  return [...ids].filter((id) => /^[a-z0-9_]+\.[A-Za-z0-9_]+$/.test(id)).sort();
}

/** Themes whose original look is dark. Their light mode came later. */
const DARK_FIRST_THEMES = new Set(["rpg", "frame"]);

/**
 * The light/dark setting a new display starts with: parent tablets follow
 * the sun, other displays keep their theme's original look.
 */
export function defaultThemeMode(kind: DisplayKind, theme: string): ThemeMode {
  if (kind === "parent" || kind === "hub") return "auto";
  return DARK_FIRST_THEMES.has(theme) ? "dark" : "light";
}

export function defaultDisplay(
  id: string,
  name: string,
  kind: DisplayKind,
  theme: string,
): DisplayConfig {
  return {
    id,
    name,
    title: "",
    kind,
    theme,
    areaId: "",
    entities: [],
    entityNames: {},
    entityAttributes: {},
    garageDoors: [],
    calendars: [],
    calendarFilters: {},
    calendarTravel: [],
    showEventLocation: false,
    calendarDays: kind === "frame" ? 2 : 7,
    weatherEntity: "",
    showHourly: true,
    weatherAlertsEntity: "",
    vikunjaProjectIds: [],
    taskDays: 0,
    showUndatedTasks: true,
    doorbell: {
      enabled: kind === "parent" || kind === "hub",
      persistent: kind === "frame",
      stream: "",
      format: "mjpeg",
      personEntity: "",
      timeoutSec: 30,
    },
    themeSchedule: { mode: defaultThemeMode(kind, theme), offsetMin: 0 },
    gradient: "aurora",
    musicAssistantToken: "",
    vikunjaToken: "",
  };
}

export function defaultConfig(): AppConfig {
  return {
    version: 2,
    connections: {
      ha: { url: "", token: "" },
      musicAssistant: { url: "" },
      vikunja: { url: "" },
      go2rtc: { url: "" },
      immichKiosk: { url: "" },
      carto: { apiKey: "" },
      uptimeKuma: { url: "", apiKey: "" },
      travel: { provider: "waze", googleApiKey: "", wazeRegion: "us" },
    },
    displays: [
      defaultDisplay("kidS", "kidS", "kid", "cats"),
      defaultDisplay("kidL", "kidL", "kid", "beetle"),
      defaultDisplay("parentS", "ParentS", "parent", "material"),
      defaultDisplay("parentH", "ParentH", "parent", "material"),
      defaultDisplay("frame", "Frame TV", "frame", "frame"),
    ],
    alertRules: [],
  };
}
