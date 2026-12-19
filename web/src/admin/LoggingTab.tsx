import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { levelRank, LOG_LEVELS, type LogEntry, type LogLevel } from "../../../shared/logs.js";
import { api } from "./api.js";
import { LogFilesCard } from "./LogFilesCard.js";

/** Lines kept in the browser. The server keeps its own 2000. */
const MAX_LINES = 2000;

const LEVEL_HELP: Record<LogLevel, string> = {
  trace: "Everything, including very chatty internals",
  debug: "Detail for tracking down a problem",
  info: "Normal activity, such as requests and connections (default)",
  warn: "Only problems and things worth a look",
  error: "Only failures",
  fatal: "Only crashes",
};

type Status = "connecting" | "live" | "reconnecting" | "paused";

function time(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** A short, readable line from the fields pino adds (request, response, error). */
function summary(e: LogEntry): string {
  const d = e.data;
  if (!d) return "";
  const parts: string[] = [];
  const req = d.req as { method?: string; url?: string } | undefined;
  const res = d.res as { statusCode?: number } | undefined;
  const err = d.err as { message?: string } | undefined;
  if (req?.method) parts.push(`${req.method} ${req.url ?? ""}`);
  if (res?.statusCode) parts.push(`→ ${res.statusCode}`);
  if (typeof d.responseTime === "number") parts.push(`${Math.round(d.responseTime)} ms`);
  if (typeof d.display === "string") parts.push(`display ${d.display}`);
  if (err?.message && !e.msg.includes(err.message)) parts.push(err.message);
  return parts.join("  ");
}

function asText(e: LogEntry): string {
  const extra = e.data ? ` ${JSON.stringify(e.data)}` : "";
  return `${new Date(e.time).toISOString()} ${e.level.toUpperCase().padEnd(5)} ${e.msg}${extra}`;
}

export function LoggingTab(props: { onError: (err: unknown) => void }) {
  const [level, setLevel] = useState<LogLevel | null>(null);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [show, setShow] = useState<LogLevel>("trace");
  const [search, setSearch] = useState("");
  const [paused, setPaused] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [connected, setConnected] = useState<"connecting" | "live" | "reconnecting">("connecting");
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [follow, setFollow] = useState(true);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const pending = useRef<LogEntry[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const onError = useRef(props.onError);
  onError.current = props.onError;

  const append = (more: LogEntry[]) =>
    setEntries((prev) => {
      const next = prev.concat(more);
      return next.length > MAX_LINES ? next.slice(next.length - MAX_LINES) : next;
    });

  useEffect(() => {
    let source: EventSource | null = null;
    let cancelled = false;
    api
      .logs()
      .then((r) => {
        if (cancelled) return;
        setLevel(r.level);
        setEntries(r.entries.slice(-MAX_LINES));
        const last = r.entries.at(-1)?.seq ?? 0;
        source = new EventSource(`/api/admin/logs/stream?since=${last}`);
        source.onopen = () => setConnected("live");
        source.onmessage = (ev) => {
          const e = JSON.parse(ev.data) as LogEntry;
          if (pausedRef.current) {
            pending.current.push(e);
            setWaiting(pending.current.length);
          } else append([e]);
        };
        source.onerror = () => {
          if (source?.readyState === EventSource.CLOSED) {
            // The server refused the stream, most likely because the session ended.
            setConnected("reconnecting");
            api.logs().catch((err) => onError.current(err));
          } else setConnected("reconnecting");
        };
      })
      .catch((err) => onError.current(err));
    return () => {
      cancelled = true;
      source?.close();
    };
  }, []);

  // Keep the newest line in view unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [entries, follow, show, search]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };

  const resume = () => {
    append(pending.current);
    pending.current = [];
    setWaiting(0);
    setPaused(false);
    setFollow(true);
  };

  const changeLevel = async (next: LogLevel) => {
    const prev = level;
    setLevel(next);
    try {
      await api.setLogLevel(next);
    } catch (err) {
      setLevel(prev);
      props.onError(err);
    }
  };

  const clear = async () => {
    try {
      await api.clearLogs();
      setEntries([]);
      pending.current = [];
      setWaiting(0);
      setOpen(new Set());
    } catch (err) {
      props.onError(err);
    }
  };

  const q = search.trim().toLowerCase();
  const minRank = levelRank(show);
  const visible = entries.filter(
    (e) => levelRank(e.level) >= minRank && (!q || asText(e).toLowerCase().includes(q)),
  );

  const download = () => {
    const blob = new Blob([visible.map(asText).join("\n") + "\n"], { type: "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hadash-${new Date().toISOString().replace(/[:.]/g, "-")}.log`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const toggle = (seq: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });

  const status: Status = paused ? "paused" : connected;
  const statusText: Record<Status, string> = {
    connecting: "Connecting…",
    live: "Live",
    reconnecting: "Reconnecting…",
    paused: waiting ? `Paused, ${waiting} new` : "Paused",
  };

  return (
    <div class="logs">
      <section class="card logs-settings">
        <div class="logs-level">
          <label class="field">
            <span class="field-label">Log level</span>
            <select
              value={level ?? ""}
              disabled={!level}
              onChange={(e) => changeLevel((e.target as HTMLSelectElement).value as LogLevel)}
            >
              {LOG_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l[0]!.toUpperCase() + l.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <p class="muted">
            {level ? LEVEL_HELP[level] : ""}. The server records this level and above. It takes effect right away and
            is kept after a restart.
          </p>
        </div>
      </section>

      <section class="card logs-viewer">
        <div class="logs-toolbar">
          <span class={`logs-status logs-status--${status}`}>{statusText[status]}</span>
          <label class="inline">
            <span class="muted">Show</span>
            <select value={show} onChange={(e) => setShow((e.target as HTMLSelectElement).value as LogLevel)}>
              {LOG_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {l === "trace" ? "All levels" : `${l[0]!.toUpperCase() + l.slice(1)} and above`}
                </option>
              ))}
            </select>
          </label>
          <input
            type="search"
            class="logs-search"
            placeholder="Filter text"
            value={search}
            onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
          />
          <span class="spacer" />
          {paused ? (
            <button type="button" onClick={resume}>Resume</button>
          ) : (
            <button type="button" onClick={() => setPaused(true)}>Pause</button>
          )}
          <button type="button" disabled={!visible.length} onClick={download}>Download</button>
          <button type="button" class="btn-danger" disabled={!entries.length} onClick={clear} title="Clears the lines kept in memory. Log files are kept.">Clear</button>
        </div>

        <div class="logs-list" ref={listRef} onScroll={onScroll} role="log" aria-live="off">
          {visible.length === 0 ? (
            <p class="muted logs-empty">{entries.length ? "No lines match the filter." : "No log lines yet."}</p>
          ) : (
            visible.map((e) => {
              const extra = summary(e);
              return (
                <div key={e.seq} class={`logs-line logs-line--${e.level}`}>
                  <button type="button" class="logs-row" disabled={!e.data} onClick={() => toggle(e.seq)}>
                    <span class="logs-time">{time(e.time)}</span>
                    <span class={`logs-badge logs-badge--${e.level}`}>{e.level}</span>
                    <span class="logs-msg">
                      {e.msg}
                      {extra && <span class="logs-extra">{extra}</span>}
                    </span>
                  </button>
                  {open.has(e.seq) && e.data && <pre class="logs-data">{JSON.stringify(e.data, null, 2)}</pre>}
                </div>
              );
            })
          )}
        </div>
        {!follow && !paused && (
          <button
            type="button"
            class="logs-jump"
            onClick={() => {
              setFollow(true);
            }}
          >
            Jump to newest
          </button>
        )}
      </section>

      <LogFilesCard onError={props.onError} />
    </div>
  );
}
