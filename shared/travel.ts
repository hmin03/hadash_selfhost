import { compileFilter, type CalendarFilter } from "./calendar.js";

/** Drive times for calendar events that have a location. */

export const TRAVEL_PROVIDERS = ["waze", "google"] as const;
export type TravelProvider = (typeof TRAVEL_PROVIDERS)[number];

export const TRAVEL_PROVIDER_NAME: Record<TravelProvider, string> = { waze: "Waze", google: "Google Maps" };

/** Waze's servers, as Home Assistant names them. */
export const WAZE_REGIONS = ["us", "na", "eu", "il", "au"] as const;
export type WazeRegion = (typeof WAZE_REGIONS)[number];

/** Drive times are looked up from this long before an event until it starts. */
export const TRAVEL_WINDOW_MS = 2 * 60 * 60_000;

export type TrafficLevel = "light" | "moderate" | "heavy";

/**
 * How busy the route is, from the drive now against what is usual for the
 * same drive. Null when there is nothing to compare with. Delays under 3
 * minutes count as light, so a short drive isn't red over one stop light.
 */
export function trafficLevel(minutes: number, baselineMinutes: number | null): TrafficLevel | null {
  if (baselineMinutes === null || !(baselineMinutes > 0)) return null;
  const ratio = minutes / baselineMinutes;
  if (minutes - baselineMinutes < 3 || ratio < 1.15) return "light";
  return ratio < 1.4 ? "moderate" : "heavy";
}

export interface TravelTime {
  /** Which event it is for (see travelKey). */
  key: string;
  minutes: number;
  traffic: TrafficLevel | null;
  provider: TravelProvider;
}

/** Matches a drive time to its event. An event on several calendars shows once, so the calendar isn't part of it. */
export function travelKey(title: string, startMs: number): string {
  return `${title}|${startMs}`;
}

/** Whether a location could be driven to. Video call links and names can't. */
export function isDrivable(location: string): boolean {
  const s = location.trim();
  return s !== "" && !/^(https?:\/\/|www\.)/i.test(s) && !/^(online|virtual|(microsoft )?teams( meeting)?|zoom( meeting)?|google meet|webex|phone( call)?|tbd|tba)$/i.test(s);
}

export interface TravelEvent {
  key: string;
  destination: string;
  startMs: number;
}

/**
 * The events in a calendar.get_events response that need a drive time now:
 * shown on the display, timed, with a place to go, and starting within the window.
 */
export function eventsNeedingTravel(
  response: unknown,
  nowMs: number,
  filters: Record<string, CalendarFilter> = {},
): TravelEvent[] {
  if (typeof response !== "object" || response === null) return [];
  const out = new Map<string, TravelEvent>();
  for (const [calendar, value] of Object.entries(response as Record<string, { events?: Record<string, unknown>[] }>)) {
    const passes = compileFilter(filters[calendar]);
    for (const ev of value?.events ?? []) {
      const { start, summary, location } = ev;
      // All-day events have a bare date and no time to arrive by.
      if (typeof start !== "string" || !start.includes("T") || typeof summary !== "string" || !summary) continue;
      if (typeof location !== "string" || !isDrivable(location) || !passes(summary)) continue;
      const startMs = Date.parse(start);
      if (!(startMs > nowMs && startMs - nowMs <= TRAVEL_WINDOW_MS)) continue;
      const key = travelKey(summary, startMs);
      if (!out.has(key)) out.set(key, { key, destination: location.trim().replace(/\s+/g, " "), startMs });
    }
  }
  return [...out.values()].sort((a, b) => a.startMs - b.startMs);
}

/** "25 min", "1 hr" or "1 hr 10 min". */
export function formatDrive(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h > 0 && `${h} hr`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(" ");
}
