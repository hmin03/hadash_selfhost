import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_LOG_FILE_SETTINGS,
  LOG_FILE_LIMITS,
  LOG_LEVELS,
  type LogEntry,
  type LogFileSettings,
  type LogLevel,
} from "../../shared/logs.js";

const LEVEL_BY_NUMBER: Record<number, LogLevel> = { 10: "trace", 20: "debug", 30: "info", 40: "warn", 50: "error", 60: "fatal" };
/** Fields pino adds to every line that the log view doesn't need. */
const SKIP = new Set(["level", "time", "msg", "pid", "hostname", "v"]);

export function isLogLevel(v: unknown): v is LogLevel {
  return typeof v === "string" && (LOG_LEVELS as readonly string[]).includes(v);
}

/**
 * Keeps the most recent log lines in memory for the admin page and passes
 * new ones to live viewers. It is the pino destination: pino writes one JSON
 * line per call, which is echoed to stdout (for `docker compose logs`),
 * handed to the file sink when there is one, and parsed into an entry.
 */
export class LogBuffer {
  private entries: LogEntry[] = [];
  private seq = 0;
  private listeners = new Set<(e: LogEntry) => void>();
  private inFlight = new Map<string, { method?: string; url?: string }>();
  /** Also gets every raw line, e.g. to write log files. */
  sink: ((line: string) => void) | null = null;

  constructor(
    private readonly capacity = 2000,
    private readonly echo = true,
  ) {}

  /** pino destination interface. */
  write(line: string): void {
    if (this.echo) process.stdout.write(line);
    this.sink?.(line);
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(line);
    } catch {
      return;
    }
    const data: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) if (!SKIP.has(k)) data[k] = v;
    // Fastify's "request completed" line has no URL. Carry it over from the
    // request's first line so each line reads on its own.
    const reqId = typeof raw.reqId === "string" ? raw.reqId : "";
    const req = raw.req as { method?: string; url?: string } | undefined;
    if (reqId && req?.url) {
      this.inFlight.set(reqId, { method: req.method, url: req.url });
      if (this.inFlight.size > 500) this.inFlight.delete(this.inFlight.keys().next().value!);
    } else if (reqId && raw.res) {
      const started = this.inFlight.get(reqId);
      if (started) data.req = started;
      this.inFlight.delete(reqId);
    }
    const entry: LogEntry = {
      seq: ++this.seq,
      time: typeof raw.time === "number" ? raw.time : Date.now(),
      level: LEVEL_BY_NUMBER[raw.level as number] ?? "info",
      msg: typeof raw.msg === "string" ? raw.msg : "",
      ...(Object.keys(data).length ? { data } : {}),
    };
    this.entries.push(entry);
    if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity);
    for (const fn of this.listeners) fn(entry);
  }

  /** Buffered entries newer than `since` (a seq number). */
  since(since = 0, limit = this.capacity): LogEntry[] {
    const i = this.entries.findIndex((e) => e.seq > since);
    if (i < 0) return [];
    return this.entries.slice(Math.max(i, this.entries.length - limit));
  }

  clear(): void {
    this.entries = [];
  }

  subscribe(fn: (e: LogEntry) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export interface LogSettings {
  level: LogLevel;
  files: LogFileSettings;
}

/** Fill in and clamp log file settings from untrusted input. */
export function normalizeLogFileSettings(input: unknown, base: LogFileSettings = DEFAULT_LOG_FILE_SETTINGS): LogFileSettings {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const num = (key: keyof typeof LOG_FILE_LIMITS) => {
    const v = Number(raw[key]);
    const { min, max } = LOG_FILE_LIMITS[key];
    return Number.isFinite(v) && raw[key] !== null && raw[key] !== "" ? Math.min(max, Math.max(min, Math.round(v))) : base[key];
  };
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : base.enabled,
    retentionDays: num("retentionDays"),
    maxFileMB: num("maxFileMB"),
    maxTotalMB: num("maxTotalMB"),
  };
}

/** Saved logging settings, in logging.json in the data directory. */
export async function loadLogSettings(dataDir: string, fallbackLevel: LogLevel): Promise<LogSettings> {
  let raw: { level?: unknown; files?: unknown } = {};
  try {
    raw = JSON.parse(await readFile(path.join(dataDir, "logging.json"), "utf8"));
  } catch {
    /* none saved yet */
  }
  return {
    level: isLogLevel(raw.level) ? raw.level : fallbackLevel,
    files: normalizeLogFileSettings(raw.files),
  };
}

export async function saveLogSettings(dataDir: string, settings: LogSettings): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, "logging.json");
  await writeFile(`${file}.tmp`, JSON.stringify(settings, null, 2));
  await rename(`${file}.tmp`, file);
}
