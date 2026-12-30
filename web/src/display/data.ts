import { subscribeEntities, type Connection, type HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { buildAgenda, SPAN_PADDING_DAYS, type Agenda, type AgendaEvent, type CalendarFilter } from "../../../shared/calendar.js";
import type { ActiveAlert } from "../../../shared/alerts.js";
import type { AlertRule, PublicDisplayConfig } from "../../../shared/types.js";
import { travelKey, type TravelTime } from "../../../shared/travel.js";
import type { ForecastDay } from "../../../shared/weather.js";
import { connectDisplay, type ConnectionStatus } from "../lib/ha.js";

/** Display config from the server, re-read every minute to pick up admin edits. */
export function useDisplayConfig(id: string) {
  const [config, setConfig] = useState<PublicDisplayConfig | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`/api/displays/${encodeURIComponent(id)}`)
        .then((r) => {
          if (r.status === 404) throw new Error(`No display named "${id}". Add it in /admin.`);
          if (!r.ok) throw new Error(`Server returned ${r.status}`);
          return r.json() as Promise<PublicDisplayConfig>;
        })
        .then((c) => {
          if (cancelled) return;
          // Keep the same object when nothing changed so widgets don't refetch.
          setConfig((prev) => (JSON.stringify(prev) === JSON.stringify(c) ? prev : c));
          setError("");
        })
        .catch((e: Error) => !cancelled && setError(e.message));
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id]);
  return { config, error };
}

/**
 * Uptime Kuma alerts for this display, worked out by the server. If the server
 * can't be reached, the last ones stay up.
 */
export function useUptimeAlerts(id: string, rules: AlertRule[] | undefined) {
  const [alerts, setAlerts] = useState<ActiveAlert[]>([]);
  // Re-read right away when the rules change.
  const key = JSON.stringify(rules?.filter((r) => r.uptimeKuma) ?? []);
  useEffect(() => {
    if (key === "[]") {
      setAlerts([]);
      return;
    }
    let cancelled = false;
    const load = () =>
      fetch(`/api/displays/${encodeURIComponent(id)}/uptime-alerts`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<ActiveAlert[]>;
        })
        .then((next) => {
          if (!cancelled) setAlerts((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        })
        .catch(() => {
          /* keep the last alerts; try again on the next tick */
        });
    load();
    const timer = setInterval(load, 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id, key]);
  return alerts;
}

/** Live HA connection and entity states through the proxy. */
export function useHa(id: string) {
  const [conn, setConn] = useState<Connection | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>({ state: "connecting" });
  const [entities, setEntities] = useState<HassEntities>({});
  // Bumped on every (re)connect so one-shot fetches can refresh.
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let closed = false;
    let unsub: (() => void) | undefined;
    let c: Connection | undefined;
    const onReady = () => setEpoch((e) => e + 1);
    connectDisplay(id, setStatus).then((connection) => {
      if (closed) return connection.close();
      c = connection;
      setConn(connection);
      setEpoch((e) => e + 1);
      connection.addEventListener("ready", onReady);
      unsub = subscribeEntities(connection, setEntities);
    });
    return () => {
      closed = true;
      unsub?.();
      c?.removeEventListener("ready", onReady);
      c?.close();
    };
  }, [id]);

  return { conn, status, entities, epoch };
}

/**
 * How long until the clock next reaches a multiple of `intervalMs`. Intervals
 * that divide a minute therefore always include the moment the minute changes.
 */
export function msUntilNextTick(nowMs: number, intervalMs: number): number {
  return intervalMs - (nowMs % intervalMs);
}

/** The current time, refreshed on the clock's own boundaries so the minute flips on time. */
export function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    // Re-aimed after every tick, so a late or early timer never adds up.
    const schedule = () => {
      t = setTimeout(() => {
        setNow(new Date());
        schedule();
      }, msUntilNextTick(Date.now(), intervalMs));
    };
    schedule();
    return () => clearTimeout(t);
  }, [intervalMs]);
  return now;
}

/**
 * Daily or hourly forecast via weather/subscribe_forecast (re-subscribes
 * itself after reconnects). Empty when the weather entity doesn't offer
 * that forecast type.
 */
export function useForecast(conn: Connection | null, entityId: string, type: "daily" | "hourly" = "daily") {
  const [forecast, setForecast] = useState<ForecastDay[]>([]);
  useEffect(() => {
    if (!conn || !entityId) {
      setForecast([]);
      return;
    }
    let unsub: (() => void) | undefined;
    let closed = false;
    conn
      .subscribeMessage<{ forecast: ForecastDay[] | null }>(
        (msg) => setForecast(msg.forecast ?? []),
        { type: "weather/subscribe_forecast", entity_id: entityId, forecast_type: type },
        { resubscribe: true },
      )
      .then((u) => {
        if (closed) u();
        else unsub = u;
      })
      .catch(() => setForecast([]));
    return () => {
      closed = true;
      void unsub?.();
    };
  }, [conn, entityId, type]);
  return forecast;
}

/** Drive times for this display's events that start soon, worked out by the server. */
function useTravelTimes(displayId: string, calendars: string[]) {
  const [times, setTimes] = useState<TravelTime[]>([]);
  const key = calendars.join(",");
  useEffect(() => {
    if (!key) {
      setTimes([]);
      return;
    }
    let cancelled = false;
    const load = () =>
      fetch(`/api/displays/${encodeURIComponent(displayId)}/travel-times`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<TravelTime[]>;
        })
        .then((next) => {
          if (!cancelled) setTimes((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
        })
        .catch(() => {
          // An old drive time could make someone late, so show none.
          if (!cancelled) setTimes([]);
        });
    load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [displayId, key]);
  return times;
}

const NO_CALENDARS: string[] = [];

/** The display's agenda, with drive times on the events that have one. The smart display shows no calendar. */
export function useDisplayAgenda(conn: Connection | null, config: PublicDisplayConfig, epoch: number): Agenda | null {
  const { display } = config;
  const hub = display.kind === "hub";
  const agenda = useAgenda(conn, hub ? NO_CALENDARS : display.calendars, display.calendarDays, epoch, display.calendarFilters);
  const times = useTravelTimes(display.id, hub ? NO_CALENDARS : display.calendarTravel);
  return useMemo(() => {
    if (!agenda || times.length === 0) return agenda;
    const byKey = new Map(times.map((t) => [t.key, t]));
    const withDrive = (e: AgendaEvent) => {
      const drive = e.allDay ? undefined : byKey.get(travelKey(e.title, e.start.getTime()));
      return drive ? { ...e, drive } : e;
    };
    return {
      spans: agenda.spans.map(withDrive),
      days: agenda.days.map((d) => ({ ...d, events: d.events.map(withDrive) })),
    };
  }, [agenda, times]);
}

/** Title-only agenda for the next `days` days, refreshed every 10 minutes. */
function useAgenda(
  conn: Connection | null,
  calendars: string[],
  days: number,
  epoch: number,
  filters: Record<string, CalendarFilter> = {},
) {
  const [agenda, setAgenda] = useState<Agenda | null>(null);
  const key = calendars.join(",");
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    if (!conn || calendars.length === 0) {
      setAgenda(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const now = new Date();
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - SPAN_PADDING_DAYS);
      const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days + SPAN_PADDING_DAYS);
      try {
        const result = await conn.sendMessagePromise<{ response: unknown }>({
          type: "call_service",
          domain: "calendar",
          service: "get_events",
          target: { entity_id: calendars },
          service_data: { start_date_time: start.toISOString(), end_date_time: end.toISOString() },
          return_response: true,
        });
        if (!cancelled) setAgenda(buildAgenda(result.response, now, days, filters));
      } catch {
        /* keep the last agenda; try again on the next tick */
      }
    };
    load();
    const timer = setInterval(load, 10 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [conn, key, days, epoch, filterKey]);
  return agenda;
}

export interface Task {
  id: number;
  title: string;
  done: boolean;
  due: string | null;
  priority: number;
  /** Plain-text notes, "" when there are none. */
  description: string;
  labels: string[];
}

/** Vikunja tasks for this display. Toggling is optimistic and rolls back on error. */
export function useTasks(displayId: string, enabled: boolean) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState("");
  const pending = useRef(0);

  const load = useCallback(async () => {
    if (pending.current > 0) return;
    try {
      const r = await fetch(`/api/displays/${encodeURIComponent(displayId)}/tasks`);
      if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
      setTasks((await r.json()) as Task[]);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [displayId]);

  useEffect(() => {
    if (!enabled) {
      setTasks(null);
      return;
    }
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [enabled, load]);

  const toggle = useCallback(
    async (task: Task) => {
      const done = !task.done;
      pending.current++;
      setTasks((ts) => ts?.map((t) => (t.id === task.id ? { ...t, done } : t)) ?? ts);
      try {
        const r = await fetch(`/api/displays/${encodeURIComponent(displayId)}/tasks/${task.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ done }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
      } catch {
        setTasks((ts) => ts?.map((t) => (t.id === task.id ? { ...t, done: task.done } : t)) ?? ts);
      } finally {
        pending.current--;
      }
    },
    [displayId],
  );

  return { tasks, error, toggle };
}

/** The display's task list, off when no Vikunja project is chosen for it. */
export function useDisplayTasks(displayId: string, config: PublicDisplayConfig) {
  const enabled = config.hasVikunja && config.display.vikunjaProjectIds.length > 0;
  return { enabled, ...useTasks(displayId, enabled) };
}

export type DisplayTasks = ReturnType<typeof useDisplayTasks>;
