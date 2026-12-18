/** Turn HA calendar.get_events responses into a title-only agenda. */

export interface AgendaEvent {
  title: string;
  calendar: string;
  start: Date;
  allDay: boolean;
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
 * Only titles and start times are kept. Events from several calendars with
 * the same title and start are shown once.
 */
export function buildAgenda(response: unknown, now: Date, days: number): AgendaDay[] {
  const byDay = new Map<number, AgendaEvent[]>();
  const seen = new Set<string>();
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
      if (seen.has(key)) continue;
      seen.add(key);
      const list = byDay.get(day.getTime()) ?? [];
      list.push({ title: ev.summary, calendar, start: parsed.date, allDay: parsed.allDay || parsed.date < today });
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
