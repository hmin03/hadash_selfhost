/** Helpers for HA weather entities and the NWS alerts sensor. */

export interface WeatherAlert {
  title: string;
  severity: "extreme" | "severe" | "moderate" | "minor" | "unknown";
  expires: string | null;
}

const SEVERITIES = ["extreme", "severe", "moderate", "minor"] as const;

function pick(obj: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) if (obj[k] !== undefined && obj[k] !== null && obj[k] !== "") return obj[k];
  return undefined;
}

/**
 * Read alerts from an NWS alerts sensor. The HACS nws_alerts integration
 * keeps a list under the `Alerts` attribute with Event/Headline/Severity
 * fields. Other sensors are read loosely: a numeric state > 0 with a title.
 */
export function parseWeatherAlerts(
  entity: { state: string; attributes: Record<string, unknown> } | undefined,
): WeatherAlert[] {
  if (!entity) return [];
  const list = pick(entity.attributes, "Alerts", "alerts");
  if (Array.isArray(list)) {
    const out: WeatherAlert[] = [];
    const seen = new Set<string>();
    for (const raw of list) {
      if (typeof raw !== "object" || raw === null) continue;
      const a = raw as Record<string, unknown>;
      const title = String(pick(a, "Event", "event", "Headline", "headline", "title", "Title") ?? "").trim();
      if (!title || seen.has(title)) continue;
      seen.add(title);
      const sev = String(pick(a, "Severity", "severity") ?? "").toLowerCase();
      out.push({
        title,
        severity: (SEVERITIES as readonly string[]).includes(sev) ? (sev as WeatherAlert["severity"]) : "unknown",
        expires: (pick(a, "Expires", "expires", "Ends", "ends") as string | undefined) ?? null,
      });
    }
    return out;
  }
  const count = Number(entity.state);
  if (Number.isFinite(count) && count > 0) {
    const title = String(pick(entity.attributes, "title", "Title", "headline", "friendly_name") ?? "Weather alert");
    return [{ title, severity: "unknown", expires: null }];
  }
  return [];
}

/** HA weather conditions, grouped into the icons the themes draw. */
export type WeatherIcon = "sun" | "moon" | "partly" | "cloud" | "rain" | "storm" | "snow" | "fog" | "wind";

export function weatherIcon(condition: string | undefined): WeatherIcon {
  switch (condition) {
    case "sunny":
      return "sun";
    case "clear-night":
      return "moon";
    case "partlycloudy":
      return "partly";
    case "cloudy":
      return "cloud";
    case "rainy":
    case "pouring":
      return "rain";
    case "lightning":
    case "lightning-rainy":
    case "hail":
    case "exceptional":
      return "storm";
    case "snowy":
    case "snowy-rainy":
      return "snow";
    case "fog":
      return "fog";
    case "windy":
    case "windy-variant":
      return "wind";
    default:
      return "cloud";
  }
}

export const CONDITION_LABEL: Record<string, string> = {
  "clear-night": "clear",
  cloudy: "cloudy",
  exceptional: "wild out there",
  fog: "foggy",
  hail: "hailing",
  lightning: "stormy",
  "lightning-rainy": "stormy and rainy",
  partlycloudy: "partly cloudy",
  pouring: "pouring rain",
  rainy: "rainy",
  snowy: "snowy",
  "snowy-rainy": "sleeting",
  sunny: "sunny",
  windy: "windy",
  "windy-variant": "windy",
};

export interface ForecastDay {
  datetime: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  precipitation_probability?: number;
}

/** One hour of an hourly forecast (same shape HA uses for daily entries). */
export type ForecastHour = ForecastDay;

/**
 * The next `count` hourly entries, starting with the hour that holds `now`.
 * HA can keep serving an hour or two that has already passed between
 * updates, so those are dropped here.
 */
export function upcomingHours(forecast: ForecastHour[], now: Date, count: number): ForecastHour[] {
  const hourStart = new Date(now);
  hourStart.setMinutes(0, 0, 0);
  return forecast.filter((h) => new Date(h.datetime).getTime() >= hourStart.getTime()).slice(0, count);
}

/** Compact hour label for forecast strips: "Now", then "3PM", "4PM" (or "15", "16" in 24h locales). */
export function hourLabel(datetime: string, now: Date): string {
  const d = new Date(datetime);
  if (d.getTime() <= now.getTime()) return "Now";
  return d.toLocaleTimeString([], { hour: "numeric" }).replace(/\s/g, "");
}

/** The pieces a weather panel's background animation is built from. */
export type FxLayer = "sun" | "moon" | "stars" | "clouds" | "overcast" | "rain" | "heavy" | "snow" | "flash" | "fog" | "wind";

/**
 * Which animation layers show for an HA weather condition, back to front.
 * `night` swaps the sun for the moon and stars where HA has no night
 * variant of its own (partly cloudy, windy). Unknown conditions animate
 * nothing.
 */
export function weatherScene(condition: string | undefined, night: boolean): FxLayer[] {
  const sky: FxLayer[] = night ? ["moon", "stars"] : ["sun"];
  switch (condition) {
    case "sunny":
      return night ? ["moon", "stars"] : ["sun"];
    case "clear-night":
      return ["moon", "stars"];
    case "partlycloudy":
      return [...sky, "clouds"];
    case "cloudy":
      return ["overcast"];
    case "rainy":
      return ["clouds", "rain"];
    case "pouring":
      return ["overcast", "heavy"];
    case "lightning":
      return ["overcast", "flash"];
    case "lightning-rainy":
    case "hail":
      return ["overcast", "flash", "heavy"];
    case "exceptional":
      return ["overcast", "flash", "wind"];
    case "snowy":
      return ["clouds", "snow"];
    case "snowy-rainy":
      return ["clouds", "rain", "snow"];
    case "fog":
      return ["fog"];
    case "windy":
      return ["wind"];
    case "windy-variant":
      return ["clouds", "wind"];
    default:
      return [];
  }
}
