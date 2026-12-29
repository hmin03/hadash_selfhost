import type { AppConfig, DisplayConfig, TravelConnection } from "../../../shared/types.js";
import { eventsNeedingTravel, TRAVEL_PROVIDER_NAME, TRAVEL_WINDOW_MS, type TravelTime } from "../../../shared/travel.js";
import { haCommands } from "../ha/client.js";

/**
 * Drive times from home to calendar events, from Google's Routes API or from
 * Waze through Home Assistant's Waze Travel Time integration. The server finds
 * the events itself, so a display can't make it look up other places.
 */

export const GOOGLE_ROUTES_URL = "https://routes.googleapis.com";

/** A longer drive means the address matched a place somewhere else entirely. */
const MAX_MINUTES = 4 * 60;

interface Home {
  latitude: number;
  longitude: number;
}

type Ha = { url: string; token: string };

const homeOf = (config: { latitude?: unknown; longitude?: unknown } | undefined): Home => {
  const { latitude, longitude } = config ?? {};
  if (typeof latitude !== "number" || typeof longitude !== "number") {
    throw new Error("Set the home location in Home Assistant under Settings > System > General");
  }
  return { latitude, longitude };
};

async function googleMinutes(baseUrl: string, apiKey: string, home: Home, destination: string): Promise<number> {
  if (!apiKey) throw new Error("Enter a Google Maps API key");
  const res = await fetch(`${baseUrl}/directions/v2:computeRoutes`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "routes.duration" },
    body: JSON.stringify({
      origin: { location: { latLng: home } },
      destination: { address: destination },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_AWARE",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { routes?: { duration?: string }[]; error?: { message?: string } };
  if (!res.ok) throw new Error(`Google Maps: ${body.error?.message ?? `HTTP ${res.status}`}`);
  // Durations look like "1534s". No route at all is an empty answer.
  const seconds = Number.parseFloat(body.routes?.[0]?.duration ?? "");
  if (!Number.isFinite(seconds)) throw new Error("Google Maps found no driving route there");
  return seconds / 60;
}

async function wazeMinutes(ha: Ha, region: string, home: Home, destination: string): Promise<number> {
  let results: [{ response?: { routes?: { duration?: unknown }[] } }];
  try {
    ({ results } = await haCommands<typeof results>(
      ha.url,
      ha.token,
      [
        {
          type: "call_service",
          domain: "waze_travel_time",
          service: "get_travel_times",
          service_data: {
            origin: `${home.latitude}, ${home.longitude}`,
            destination,
            region,
            realtime: true,
            // Prefer the match nearest home when an address fits several places.
            base_coordinates: home,
          },
          return_response: true,
        },
      ],
      20_000,
    ));
  } catch (err) {
    if ((err as { code?: string }).code === "not_found") {
      throw new Error("Add the Waze Travel Time integration in Home Assistant first");
    }
    throw new Error(`Waze: ${(err as Error).message}`);
  }
  const minutes = (results[0]?.response?.routes ?? []).map((r) => r.duration).filter((d): d is number => typeof d === "number");
  if (minutes.length === 0) throw new Error("Waze found no driving route there");
  return Math.min(...minutes);
}

export interface TravelTimeOptions {
  /** Google Routes API host. Tests point it at a fake server. */
  googleBaseUrl?: string;
  /** How long a drive time, or a failed lookup, is reused. */
  routeMaxAgeMs?: number;
  /** How long a display's answer is reused. */
  displayMaxAgeMs?: number;
}

export class TravelTimes {
  private routes = new Map<string, { at: number; minutes: Promise<number | null> }>();
  private displays = new Map<string, { at: number; times: Promise<TravelTime[]> }>();
  private readonly googleBaseUrl: string;
  private readonly routeMaxAgeMs: number;
  private readonly displayMaxAgeMs: number;

  constructor(
    private readonly config: () => AppConfig,
    private readonly log: (message: string) => void = () => {},
    opts: TravelTimeOptions = {},
  ) {
    this.googleBaseUrl = opts.googleBaseUrl ?? GOOGLE_ROUTES_URL;
    this.routeMaxAgeMs = opts.routeMaxAgeMs ?? 10 * 60_000;
    this.displayMaxAgeMs = opts.displayMaxAgeMs ?? 45_000;
  }

  /** Forget everything, e.g. when the config changes. */
  reset(): void {
    this.routes.clear();
    this.displays.clear();
  }

  /** Drive times for a display's events that start soon. */
  forDisplay(display: DisplayConfig): Promise<TravelTime[]> {
    const cached = this.displays.get(display.id);
    if (cached && Date.now() - cached.at < this.displayMaxAgeMs) return cached.times;
    const times = this.load(display);
    this.displays.set(display.id, { at: Date.now(), times });
    return times;
  }

  /** One lookup that reports what went wrong, for the admin page's test. */
  async test(travel: TravelConnection, destination: string): Promise<number> {
    const { ha } = this.config().connections;
    const { results } = await haCommands<[Partial<Home>]>(ha.url, ha.token, [{ type: "get_config" }]);
    return this.lookup(travel, homeOf(results[0]), destination);
  }

  private lookup(travel: TravelConnection, home: Home, destination: string): Promise<number> {
    return travel.provider === "google"
      ? googleMinutes(this.googleBaseUrl, travel.googleApiKey, home, destination)
      : wazeMinutes(this.config().connections.ha, travel.wazeRegion, home, destination);
  }

  private async load(display: DisplayConfig): Promise<TravelTime[]> {
    const { ha, travel } = this.config().connections;
    if (display.calendarTravel.length === 0) return [];
    const now = Date.now();
    const { results } = await haCommands<[Partial<Home>, { response?: unknown }]>(ha.url, ha.token, [
      { type: "get_config" },
      {
        type: "call_service",
        domain: "calendar",
        service: "get_events",
        target: { entity_id: display.calendarTravel },
        service_data: {
          start_date_time: new Date(now).toISOString(),
          end_date_time: new Date(now + TRAVEL_WINDOW_MS + 60_000).toISOString(),
        },
        return_response: true,
      },
    ]);
    const events = eventsNeedingTravel(results[1]?.response, now, display.calendarFilters);
    if (events.length === 0) return [];
    const home = homeOf(results[0]);
    const times = await Promise.all(
      events.map(async (e) => ({ key: e.key, minutes: await this.route(travel, home, e.destination), provider: travel.provider })),
    );
    return times.filter((t): t is TravelTime => t.minutes !== null);
  }

  /** A drive time in whole minutes, shared by every display and event going there. Null when there is none to show. */
  private route(travel: TravelConnection, home: Home, destination: string): Promise<number | null> {
    const now = Date.now();
    for (const [key, r] of this.routes) if (now - r.at >= this.routeMaxAgeMs) this.routes.delete(key);
    const key = destination.toLowerCase();
    const cached = this.routes.get(key);
    if (cached) return cached.minutes;
    const minutes = this.lookup(travel, home, destination).then(
      (m) => {
        const rounded = Math.round(m);
        if (rounded > MAX_MINUTES) {
          this.log(`${TRAVEL_PROVIDER_NAME[travel.provider]} put an event ${rounded} minutes away, so its drive time is hidden. A fuller address may help.`);
          return null;
        }
        // Under a minute means the event is at home.
        return rounded >= 1 ? rounded : null;
      },
      (err: Error) => {
        this.log(`Drive time lookup failed: ${err.message}`);
        return null;
      },
    );
    this.routes.set(key, { at: now, minutes });
    return minutes;
  }
}
