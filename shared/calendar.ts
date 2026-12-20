/** Turn HA calendar.get_events responses into an agenda for the dashboards. */

export interface AgendaEvent {
  title: string;
  calendar: string;
  start: Date;
  /** End time, or for all-day events the exclusive end date. Null when unknown. */
  end: Date | null;
  allDay: boolean;
  /** Empty when the calendar has no location for the event. */
  location: string;
  /** Empty when the calendar has no description for the event. */
  description: string;
}

export interface AgendaDay {
  /** Local midnight of the day. */
  date: Date;
  events: AgendaEvent[];
}

interface RawEvent {
  start?: string;
  end?: string;
  summary?: string;
  location?: string;
  description?: string;
}

/**
 * Which of a calendar's events a display shows, matched against each event's
 * title. A pattern written as /pattern/ (flags optional) is a regular
 * expression; anything else is a keyword found anywhere in the title. Both
 * ignore case. With allow patterns, only events matching one of them show;
 * events matching a block pattern never show.
 */
export interface CalendarFilter {
  allow: string[];
  block: string[];
}

export const MAX_FILTER_PATTERNS = 50;
export const MAX_FILTER_PATTERN_LENGTH = 200;

const REGEX_PATTERN = /^\/(.+)\/([a-z]*)$/s;

/** Why a pattern can't be used, or "" when it can. */
export function patternError(pattern: string): string {
  const p = pattern.trim();
  if (p.length > MAX_FILTER_PATTERN_LENGTH) return `Longer than ${MAX_FILTER_PATTERN_LENGTH} characters`;
  const m = REGEX_PATTERN.exec(p);
  if (!m) return "";
  const flags = m[2] ?? "";
  if (/[^imsu]/.test(flags)) return `Unsupported regex flag (use i, m, s or u)`;
  try {
    new RegExp(m[1] ?? "", flags);
    return "";
  } catch (e) {
    // "Invalid regular expression: /(x/: Unterminated group" → "Unterminated group"
    return e instanceof Error ? e.message.replace(/^Invalid regular expression: \/.*\/[a-z]*: /s, "") : "Not a valid regular expression";
  }
}

/** A test for one pattern, or null when it is blank or invalid. */
export function compilePattern(pattern: string): ((title: string) => boolean) | null {
  const p = pattern.trim();
  if (!p || patternError(p)) return null;
  const m = REGEX_PATTERN.exec(p);
  if (m) {
    const flags = m[2] ?? "";
    const re = new RegExp(m[1] ?? "", flags.includes("i") ? flags : `${flags}i`);
    return (title) => re.test(title);
  }
  const needle = p.toLocaleLowerCase();
  return (title) => title.toLocaleLowerCase().includes(needle);
}

type TitleTest = (title: string) => boolean;

function compileTests(filter: CalendarFilter | undefined): { allowed: TitleTest; blocked: TitleTest } {
  const compile = (list: string[] | undefined) =>
    (list ?? []).map(compilePattern).filter((t): t is TitleTest => t !== null);
  const allow = compile(filter?.allow);
  const block = compile(filter?.block);
  return {
    allowed: (title) => allow.length === 0 || allow.some((t) => t(title)),
    blocked: (title) => block.some((t) => t(title)),
  };
}

/** A test for whether an event title passes the filter. */
export function compileFilter(filter: CalendarFilter | undefined): TitleTest {
  const { allowed, blocked } = compileTests(filter);
  return (title) => allowed(title) && !blocked(title);
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** Google and Outlook descriptions can hold HTML; the dashboards show plain text. */
export function plainText(v: unknown): string {
  return text(v)
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, k: string) => ENTITIES[k] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseStart(s: string): { date: Date; allDay: boolean } | null {
  if (DATE_ONLY.test(s)) {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    return { date: new Date(y, m - 1, d), allDay: true };
  }
  const date = new Date(s);
  return Number.isNaN(date.getTime()) ? null : { date, allDay: false };
}

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * `response` is the `response` field of calendar.get_events:
 * { "calendar.x": { events: [{ start, end, summary, ... }] } }.
 * Events from several calendars with the same title and start are shown once,
 * keeping the first location and description found. `filters` holds each
 * calendar's allow and block lists. An event a calendar hides is hidden from
 * every calendar that has it (same title and start), so a hide pattern works
 * even when the event is also on another ticked calendar. An event left out
 * only by a calendar's show-only list still shows from other calendars.
 */
export function buildAgenda(
  response: unknown,
  now: Date,
  days: number,
  filters: Record<string, CalendarFilter> = {},
): AgendaDay[] {
  const byDay = new Map<number, AgendaEvent[]>();
  const seen = new Map<string, AgendaEvent>();
  const today = midnight(now);
  if (typeof response !== "object" || response === null) return [];
  const calendars = Object.entries(response as Record<string, { events?: RawEvent[] }>).map(
    ([calendar, value]) => ({ calendar, events: value?.events ?? [], tests: compileTests(filters[calendar]) }),
  );
  const keyOf = (ev: RawEvent) => {
    const parsed = ev.start && ev.summary ? parseStart(ev.start) : null;
    return parsed ? { parsed, key: `${ev.summary}|${parsed.date.getTime()}` } : null;
  };

  const hidden = new Set<string>();
  for (const { events, tests } of calendars) {
    for (const ev of events) {
      const k = keyOf(ev);
      if (k && tests.blocked(ev.summary!)) hidden.add(k.key);
    }
  }

  for (const { calendar, events, tests } of calendars) {
    for (const ev of events) {
      const k = keyOf(ev);
      if (!k || hidden.has(k.key) || !tests.allowed(ev.summary!)) continue;
      const { parsed, key } = k;
      // Multi-day events that started earlier show on today.
      const day = parsed.date < today ? today : midnight(parsed.date);
      const location = text(ev.location);
      const description = plainText(ev.description);
      const dupe = seen.get(key);
      if (dupe) {
        dupe.location ||= location;
        dupe.description ||= description;
        continue;
      }
      const end = ev.end ? parseStart(ev.end)?.date ?? null : null;
      const event: AgendaEvent = {
        title: ev.summary!,
        calendar,
        start: parsed.date,
        end,
        allDay: parsed.allDay || parsed.date < today,
        location,
        description,
      };
      seen.set(key, event);
      const list = byDay.get(day.getTime()) ?? [];
      list.push(event);
      byDay.set(day.getTime(), list);
    }
  }

  const out: AgendaDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const events = (byDay.get(date.getTime()) ?? []).sort(
      (a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime(),
    );
    out.push({ date, events });
  }
  return out;
}

const isMidnight = (d: Date) => d.getHours() === 0 && d.getMinutes() === 0;

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * When an event happens, for the details view, e.g. "Friday, December 18 ·
 * 3:30 – 4:30 PM", "Friday, December 18 · All day" or "Dec 16 – Dec 19".
 */
export function describeWhen(e: Pick<AgendaEvent, "start" | "end" | "allDay">, locale?: string): string {
  const time = (d: Date) => d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const long = (d: Date) => d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" });
  const short = (d: Date) => d.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
  // Timed events that started before today are listed as all-day; describe
  // them by their real times.
  const allDay = e.allDay && isMidnight(e.start) && (!e.end || isMidnight(e.end));
  // All-day ends are exclusive: an event ending 2026-12-19 is over at the end of the 18th.
  const lastDay =
    e.end && allDay ? new Date(e.end.getFullYear(), e.end.getMonth(), e.end.getDate() - 1) : e.end;
  if (allDay) {
    if (!lastDay || lastDay <= e.start || sameDay(lastDay, e.start)) return `${long(e.start)} · All day`;
    return `${short(e.start)} – ${short(lastDay)}`;
  }
  if (!e.end || e.end <= e.start) return `${long(e.start)} · ${time(e.start)}`;
  if (sameDay(e.start, e.end)) return `${long(e.start)} · ${time(e.start)} – ${time(e.end)}`;
  return `${short(e.start)} ${time(e.start)} – ${short(e.end)} ${time(e.end)}`;
}

/**
 * Heading for an agenda day: "Today", "Tomorrow", the weekday within the next
 * week, otherwise the weekday and date so a long look-ahead stays unambiguous.
 * `short` gives "Mon" and "Dec 28" for tight layouts.
 */
export function agendaDayLabel(day: Date, now: Date, style: "long" | "short" = "long", locale?: string): string {
  const diff = Math.round((midnight(day).getTime() - midnight(now).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (style === "short") {
    return diff > 1 && diff < 7
      ? day.toLocaleDateString(locale, { weekday: "short" })
      : day.toLocaleDateString(locale, { month: "short", day: "numeric" });
  }
  return diff > 1 && diff < 7
    ? day.toLocaleDateString(locale, { weekday: "long" })
    : day.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric" });
}
