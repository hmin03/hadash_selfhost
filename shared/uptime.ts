import { sortAlerts, type ActiveAlert } from "./alerts.js";
import type { AlertRule, UptimeKumaMonitorRef } from "./types.js";

export type UptimeStatus = "up" | "down" | "pending" | "maintenance";

/** One Uptime Kuma monitor, as the server and the admin picker see it. */
export interface UptimeMonitor extends UptimeKumaMonitorRef {
  /** Uptime Kuma's monitor type, e.g. "http", "ping" or "group". */
  type: string;
  status: UptimeStatus;
}

export interface UptimeSnapshot {
  /** Monitors that are down, longest first. */
  down: UptimeMonitor[];
  /** Uptime Kuma hasn't answered for a while. `down` is then the last known list. */
  unreachable: boolean;
}

/** Past this many monitors down at once, a rule lists the rest in one alert. */
export const MAX_ALERTS_PER_RULE = 3;

/**
 * Whether a picked monitor is this one. Uptime Kuma 1.x doesn't report ids,
 * so a pick saved from it matches by name.
 */
export function sameMonitor(a: UptimeKumaMonitorRef, b: UptimeKumaMonitorRef): boolean {
  return a.id && b.id ? a.id === b.id : a.name === b.name;
}

/**
 * Evaluate the enabled Uptime Kuma rules for one display, most severe first.
 * Each monitor is its own alert, so a second outage sounds even after the
 * first was silenced.
 */
export function evaluateUptimeAlerts(rules: AlertRule[], displayId: string, snapshot: UptimeSnapshot): ActiveAlert[] {
  const active: ActiveAlert[] = [];
  for (const rule of rules) {
    const watch = rule.uptimeKuma;
    if (!watch || !rule.enabled || !rule.displays.includes(displayId)) continue;
    const add = (key: string, message: string) =>
      active.push({
        ruleId: `${rule.id}:${key}`,
        severity: rule.severity,
        message,
        sound: rule.sound,
        repeatSec: rule.repeatSec,
        volume: rule.volume,
      });

    if (watch.alertUnreachable && snapshot.unreachable) add("unreachable", "Uptime Kuma can't be reached");

    // A group is down whenever a monitor in it is, so "all" would say everything twice.
    const down = snapshot.down.filter((m) =>
      watch.allMonitors ? m.type !== "group" : watch.monitors.some((p) => sameMonitor(p, m)),
    );
    const template = rule.message.trim() || "{name} is down";
    for (const m of down.slice(0, MAX_ALERTS_PER_RULE)) {
      add(`monitor:${m.id || m.name}`, template.replace(/\{(name|state)\}/g, (_, key) => (key === "name" ? m.name : m.status)));
    }
    const rest = down.slice(MAX_ALERTS_PER_RULE);
    if (rest.length > 0) {
      const names = rest.slice(0, 3).map((m) => m.name).join(", ");
      add("more", `${rest.length} more down: ${names}${rest.length > 3 ? "…" : ""}`);
    }
  }
  return sortAlerts(active);
}
