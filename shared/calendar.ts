import type { TravelTime } from "./travel.js";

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
  /** How long the drive there takes. Only set shortly before the event. */
  drive?: TravelTime;
}

export interface AgendaDay {
  /** Local midnight of the day. */
  date: Date;
  events: AgendaEvent[];
}

export interface Agenda {
  /** Multi-day events, each listed once. They are not repeated under `days`. */
  spans: AgendaEvent[];
  days: AgendaDay[];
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

/** A test for whether an event title passes the filter. */
export function compileFilter(filter: CalendarFilter | undefined): (title: string) => boolean {
  const compile = (list: string[] | undefined) =>
    (list ?? []).map(compilePattern).filter((t): t is (title: string) => boolean => t !== null);
  const allow = compile(filter?.allow);
  const block = compile(filter?.block);
  return (title) => (allow.length === 0 || allow.some((t) => t(title))) && !block.some((t) => t(title));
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

/** The same time of day, `n` days later. */
const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());

/**
 * How many days to fetch on each side of the look-ahead, so a run of one-day
 * entries that crosses its edge still gets its real first and last day.
 */
export const SPAN_PADDING_DAYS = 14;

/** Longer than a day. An event that only runs past midnight is not multi-day. */
const isMultiDay = (e: AgendaEvent) => e.end !== null && e.end > addDays(e.start, 1);

/**
 * Some calendars hold a multi-day event as a separate all-day entry for each
 * day. Join all-day events with the same title on back-to-back days into one.
 */
function joinRuns(events: AgendaEvent[]): AgendaEvent[] {
  const out: AgendaEvent[] = [];
  const last = new Map<string, AgendaEvent>();
  for (const e of [...events].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const end = e.end ?? addDays(e.start, 1);
    const run = last.get(e.title);
    const runEnd = run && (run.end ?? addDays(run.start, 1));
    if (run && runEnd && e.start <= runEnd) {
      run.end = end > runEnd ? end : runEnd;
      run.location ||= e.location;
      run.description ||= e.description;
    } else {
      last.set(e.title, e);
      out.push(e);
    }
  }
  return out;
}

/**
 * `response` is the `response` field of calendar.get_events:
 * { "calendar.x": { events: [{ start, end, summary, ... }] } }.
 * Events from several calendars with the same title and start are shown once,
 * keeping the first location and description found. `filters` holds each
 * calendar's allow and block lists; an event one calendar filters out can
 * still show from another calendar that has it.
 * Multi-day events come back once, in `spans`. The response may reach past
 * the look-ahead on both sides (see SPAN_PADDING_DAYS).
 */
export function buildAgenda(
  response: unknown,
  now: Date,
  days: number,
  filters: Record<string, CalendarFilter> = {},
): Agenda {
  const allDay: AgendaEvent[] = [];
  const timed: AgendaEvent[] = [];
  const seen = new Map<string, AgendaEvent>();
  const today = midnight(now);
  if (typeof response !== "object" || response === null) return { spans: [], days: [] };

  for (const [calendar, value] of Object.entries(response as Record<string, { events?: RawEvent[] }>)) {
    const passes = compileFilter(filters[calendar]);
    for (const ev of value?.events ?? []) {
      if (!ev.start || !ev.summary) continue;
      if (!passes(ev.summary)) continue;
      const parsed = parseStart(ev.start);
      if (!parsed) continue;
      const key = `${ev.summary}|${parsed.date.getTime()}`;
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
        title: ev.summary,
        calendar,
        start: parsed.date,
        end,
        allDay: parsed.allDay,
        location,
        description,
      };
      seen.set(key, event);
      (parsed.allDay ? allDay : timed).push(event);
    }
  }

  const until = addDays(today, days);
  const spans: AgendaEvent[] = [];
  const byDay = new Map<number, AgendaEvent[]>();
  for (const event of [...joinRuns(allDay), ...timed]) {
    const startedEarlier = event.start < today;
    if (event.start >= until || (startedEarlier && event.end && event.end <= today)) continue;
    // Events that started earlier have no start time to show today.
    event.allDay ||= startedEarlier;
    if (isMultiDay(event)) {
      spans.push(event);
      continue;
    }
    const day = (startedEarlier ? today : midnight(event.start)).getTime();
    byDay.set(day, [...(byDay.get(day) ?? []), event]);
  }
  spans.sort((a, b) => a.start.getTime() - b.start.getTime());

  const out: AgendaDay[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    const events = (byDay.get(date.getTime()) ?? []).sort(
      (a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime(),
    );
    out.push({ date, events });
  }
  return { spans, days: out };
}

/**
 * The days a calendar panel lists: those with events, plus today when it is
 * free. Today isn't free while a multi-day event is on.
 */
export function agendaDaysToShow({ spans, days }: Agenda): AgendaDay[] {
  return days.filter(
    (d, i) => d.events.length > 0 || (i === 0 && !spans.some((s) => s.start < addDays(d.date, 1))),
  );
}

const isMidnight = (d: Date) => d.getHours() === 0 && d.getMinutes() === 0;

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** The last day an event touches. An end at midnight belongs to the day before. */
const lastDayOf = (e: Pick<AgendaEvent, "start" | "end">) =>
  e.end && e.end > e.start ? midnight(new Date(e.end.getTime() - 1)) : midnight(e.start);

/** The dates a multi-day event covers, e.g. "Dec 30 – Jan 3". */
export function spanLabel(e: Pick<AgendaEvent, "start" | "end">, locale?: string): string {
  const short = (d: Date) => d.toLocaleDateString(locale, { month: "short", day: "numeric" });
  return `${short(e.start)} – ${short(lastDayOf(e))}`;
}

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
