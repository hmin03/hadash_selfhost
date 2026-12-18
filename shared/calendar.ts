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
 * keeping the first location and description found.
 */
export function buildAgenda(response: unknown, now: Date, days: number): AgendaDay[] {
  const byDay = new Map<number, AgendaEvent[]>();
  const seen = new Map<string, AgendaEvent>();
  const today = midnight(now);
  if (typeof response !== "object" || response === null) return [];

  for (const [calendar, value] of Object.entries(response as Record<string, { events?: RawEvent[] }>)) {
    for (const ev of value?.events ?? []) {
      if (!ev.start || !ev.summary) continue;
      const parsed = parseStart(ev.start);
      if (!parsed) continue;
      // Multi-day events that started earlier show on today.
      const day = parsed.date < today ? today : midnight(parsed.date);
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
