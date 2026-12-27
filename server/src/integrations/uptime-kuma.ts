import type { UptimeMonitor, UptimeSnapshot, UptimeStatus } from "../../../shared/uptime.js";

/**
 * Uptime Kuma monitor status, read from its Prometheus endpoint (/metrics).
 * That is the one read API that covers every monitor and takes an API key.
 */

const STATUSES: Record<string, UptimeStatus> = { "0": "down", "1": "up", "2": "pending", "3": "maintenance" };

/** Read the monitor_status lines of a Prometheus text response. */
export function parseMonitors(metrics: string): UptimeMonitor[] {
  const monitors: UptimeMonitor[] = [];
  for (const line of metrics.split("\n")) {
    const m = /^monitor_status\{(.*)\}\s+(\S+)/.exec(line);
    const status = m && STATUSES[m[2]!];
    if (!status) continue;
    const labels: Record<string, string> = {};
    for (const [, key, value] of m[1]!.matchAll(/([a-zA-Z_]\w*)="((?:[^"\\]|\\.)*)"/g)) {
      labels[key!] = value!.replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c));
    }
    const name = (labels.monitor_name ?? "").replace(/\s+/g, " ").trim();
    if (!name) continue;
    // monitor_id is only there from Uptime Kuma 2.
    monitors.push({ id: labels.monitor_id ?? "", name, type: labels.monitor_type ?? "", status });
  }
  return monitors;
}

export async function listMonitors(url: string, apiKey: string): Promise<UptimeMonitor[]> {
  if (!url) throw new Error("Uptime Kuma URL is required");
  // People paste the address bar, which Uptime Kuma always leaves on /dashboard.
  const base = url.replace(/\/dashboard(\/.*)?$/, "");
  const res = await fetch(`${base}/metrics`, {
    // An API key goes in as the password, with no user name.
    headers: apiKey ? { Authorization: `Basic ${Buffer.from(`:${apiKey}`).toString("base64")}` } : {},
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401) throw new Error("Uptime Kuma refused the API key (HTTP 401)");
  if (res.status === 404) {
    throw new Error("Uptime Kuma has no /metrics page at this URL. From version 3, turn on Prometheus API under Settings > General");
  }
  if (!res.ok) throw new Error(`Uptime Kuma returned HTTP ${res.status}`);
  const text = await res.text();
  // Even with no monitors, Uptime Kuma describes the metric.
  if (!text.includes("monitor_status")) throw new Error("That URL answered, but not with Uptime Kuma's metrics");
  return parseMonitors(text).sort((a, b) => a.name.localeCompare(b.name));
}

export interface UptimeKumaOptions {
  /** How long an answer is reused, so any number of displays costs one request. */
  maxAgeMs?: number;
  /** How long Uptime Kuma may fail to answer before it counts as unreachable. */
  graceMs?: number;
}

/** Keeps the latest monitor status, refreshed when a display asks and it's stale. */
export class UptimeKuma {
  private down: UptimeMonitor[] = [];
  private checkedAt = -Infinity;
  private failingSince: number | null = null;
  private refreshing: Promise<void> | null = null;
  /** Bumped by reset(), so an answer from the old connection is dropped. */
  private generation = 0;
  private readonly maxAgeMs: number;
  private readonly graceMs: number;

  constructor(
    private readonly connection: () => { url: string; apiKey: string },
    private readonly log: (message: string) => void = () => {},
    opts: UptimeKumaOptions = {},
  ) {
    this.maxAgeMs = opts.maxAgeMs ?? 20_000;
    this.graceMs = opts.graceMs ?? 90_000;
  }

  /** Forget everything, e.g. when the connection changes. */
  reset(): void {
    this.generation++;
    this.down = [];
    this.checkedAt = -Infinity;
    this.failingSince = null;
    this.refreshing = null;
  }

  async snapshot(): Promise<UptimeSnapshot> {
    if (!this.connection().url) return { down: [], unreachable: false };
    if (Date.now() - this.checkedAt >= this.maxAgeMs) {
      this.refreshing ??= this.refresh();
      await this.refreshing;
    }
    return {
      down: this.down,
      unreachable: this.failingSince !== null && Date.now() - this.failingSince >= this.graceMs,
    };
  }

  private async refresh(): Promise<void> {
    const generation = this.generation;
    const { url, apiKey } = this.connection();
    let monitors: UptimeMonitor[] | null = null;
    let error = "";
    try {
      monitors = await listMonitors(url, apiKey);
    } catch (err) {
      error = (err as Error).message;
    }
    if (generation !== this.generation) return;
    this.refreshing = null;
    this.checkedAt = Date.now();
    if (!monitors) {
      // Keep the last known list. Clearing it would read as "all fixed".
      if (this.failingSince === null) this.log(`Uptime Kuma check failed: ${error}`);
      this.failingSince ??= Date.now();
      return;
    }
    if (this.failingSince !== null) this.log("Uptime Kuma is answering again");
    this.failingSince = null;
    // Monitors already down keep their place; new ones go to the end.
    const place = (m: UptimeMonitor) => {
      const i = this.down.findIndex((d) => d.id === m.id && d.name === m.name);
      return i < 0 ? this.down.length : i;
    };
    this.down = monitors.filter((m) => m.status === "down").sort((a, b) => place(a) - place(b));
  }
}
