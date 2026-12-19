import { closeSync, mkdirSync, openSync, readdirSync, statSync, unlinkSync, writeSync } from "node:fs";
import path from "node:path";
import type { LogFileInfo, LogFileSettings } from "../../shared/logs.js";

/** hadash-2026-12-19.log, then hadash-2026-12-19.1.log, .2.log… when a day's file fills up. */
export const LOG_FILE_RE = /^hadash-(\d{4}-\d{2}-\d{2})(?:\.(\d+))?\.log$/;

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Local date (the container's TZ) as YYYY-MM-DD. */
function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fileName(day: string, part: number): string {
  return part === 0 ? `hadash-${day}.log` : `hadash-${day}.${part}.log`;
}

/**
 * Appends log lines to a file per day in `dir`, starting a new part when a
 * file reaches the size limit, and deletes files past the retention limits.
 * Writes are synchronous so lines land in order and sizes stay exact; the
 * dashboard logs a few lines a second at most.
 */
export class LogFiles {
  private fd: number | null = null;
  private day = "";
  private part = 0;
  private bytes = 0;
  private failed = false;

  constructor(
    readonly dir: string,
    private settings: LogFileSettings,
    private readonly now: () => number = Date.now,
    private readonly onError: (err: Error) => void = (err) => process.stderr.write(`Log file error: ${err.message}\n`),
  ) {
    if (settings.enabled) this.prune();
  }

  configure(settings: LogFileSettings): void {
    const wasEnabled = this.settings.enabled;
    this.settings = settings;
    this.failed = false;
    if (!settings.enabled) this.close();
    else if (this.fd !== null && this.bytes >= settings.maxFileMB * MB) this.rotate(this.day, this.part + 1);
    if (settings.enabled || wasEnabled) this.prune();
  }

  write(line: string): void {
    if (!this.settings.enabled || this.failed) return;
    try {
      const day = localDay(this.now());
      if (this.fd === null || day !== this.day) this.openFor(day);
      else if (this.bytes > 0 && this.bytes + Buffer.byteLength(line) > this.settings.maxFileMB * MB) {
        this.rotate(day, this.part + 1);
      }
      this.bytes += writeSync(this.fd!, line);
    } catch (err) {
      // Keep serving if the disk is full or the folder isn't writable; try again after a settings change.
      this.failed = true;
      this.close();
      this.onError(err as Error);
    }
  }

  /** Files in the folder, newest first. */
  list(): LogFileInfo[] {
    const current = this.fd !== null ? fileName(this.day, this.part) : "";
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    const files: LogFileInfo[] = [];
    for (const name of names) {
      if (!LOG_FILE_RE.test(name)) continue;
      try {
        const st = statSync(path.join(this.dir, name));
        files.push({ name, bytes: st.size, modified: st.mtimeMs, current: name === current });
      } catch {
        /* deleted meanwhile */
      }
    }
    return files.sort((a, b) => b.modified - a.modified || b.name.localeCompare(a.name));
  }

  /** Path of a log file in the folder, or null for any other name. */
  pathOf(name: string): string | null {
    return LOG_FILE_RE.test(name) ? path.join(this.dir, name) : null;
  }

  /** Delete files older than the retention period, then the oldest until under the total size. */
  prune(): void {
    const cutoff = this.now() - this.settings.retentionDays * DAY_MS;
    const files = this.list().filter((f) => !f.current);
    let total = this.list().reduce((n, f) => n + f.bytes, 0);
    const remove = (f: LogFileInfo) => {
      try {
        unlinkSync(path.join(this.dir, f.name));
        total -= f.bytes;
      } catch (err) {
        this.onError(err as Error);
      }
    };
    for (const f of files) if (f.modified < cutoff) remove(f);
    const left = files.filter((f) => f.modified >= cutoff).sort((a, b) => a.modified - b.modified || a.name.localeCompare(b.name));
    for (const f of left) {
      if (total <= this.settings.maxTotalMB * MB) break;
      remove(f);
    }
  }

  close(): void {
    if (this.fd !== null) {
      try {
        closeSync(this.fd);
      } catch {
        /* already closed */
      }
    }
    this.fd = null;
  }

  /** Continue today's newest part if it has room, so a restart doesn't start a new file. */
  private openFor(day: string): void {
    mkdirSync(this.dir, { recursive: true });
    let part = 0;
    for (const name of readdirSync(this.dir)) {
      const m = LOG_FILE_RE.exec(name);
      if (m && m[1] === day) part = Math.max(part, Number(m[2] ?? 0));
    }
    let size = 0;
    try {
      size = statSync(path.join(this.dir, fileName(day, part))).size;
    } catch {
      /* new file */
    }
    if (size >= this.settings.maxFileMB * MB) {
      part++;
      size = 0;
    }
    const isNewDay = day !== this.day && this.day !== "";
    this.open(day, part, size);
    if (isNewDay) this.prune();
  }

  private rotate(day: string, part: number): void {
    this.open(day, part, 0);
    this.prune();
  }

  private open(day: string, part: number, size: number): void {
    this.close();
    this.fd = openSync(path.join(this.dir, fileName(day, part)), "a");
    this.day = day;
    this.part = part;
    this.bytes = size;
  }
}
