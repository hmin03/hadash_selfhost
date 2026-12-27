import type { AlertRule, AlertSeverity, AlertSound } from "./types.js";

/** Minimal slice of an HA entity state that alert rules need. */
export interface EntityStateLike {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
}

export interface ActiveAlert {
  /** The rule's id, plus the monitor for Uptime Kuma rules, which can have several alerts on. */
  ruleId: string;
  severity: AlertSeverity;
  message: string;
  sound: AlertSound;
  repeatSec: number;
  volume: number;
}

const UNAVAILABLE = new Set(["unavailable", "unknown"]);

function listValues(value: string): string[] {
  return value
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length > 0);
}

function readValue(rule: AlertRule, entity: EntityStateLike): string | undefined {
  if (!rule.attribute) return entity.state;
  const raw = entity.attributes[rule.attribute];
  if (raw === undefined || raw === null) return undefined;
  return typeof raw === "string" ? raw : JSON.stringify(raw);
}

/** True when the rule's condition holds for this entity. */
export function ruleMatches(rule: AlertRule, entity: EntityStateLike | undefined): boolean {
  if (rule.operator === "unavailable") {
    return entity === undefined || UNAVAILABLE.has(entity.state);
  }
  if (entity === undefined) return false;
  // A sensor that is offline should not trip value comparisons.
  if (!rule.attribute && UNAVAILABLE.has(entity.state)) return false;

  const actual = readValue(rule, entity);
  if (actual === undefined) return false;
  const a = actual.trim().toLowerCase();
  const expected = rule.value.trim().toLowerCase();

  switch (rule.operator) {
    case "eq":
      return a === expected;
    case "neq":
      return a !== expected;
    case "in":
      return listValues(rule.value).includes(a);
    case "not_in":
      return !listValues(rule.value).includes(a);
    case "gt":
    case "lt": {
      const n = Number(actual);
      const t = Number(rule.value);
      if (!Number.isFinite(n) || !Number.isFinite(t)) return false;
      return rule.operator === "gt" ? n > t : n < t;
    }
    default:
      return false;
  }
}

export function renderAlertMessage(rule: AlertRule, entity: EntityStateLike | undefined): string {
  const name =
    (entity?.attributes.friendly_name as string | undefined) ?? rule.entityId;
  const state = entity ? (readValue(rule, entity) ?? "") : "unavailable";
  const template = rule.message.trim() || `${rule.name || "{name}"}: {state}`;
  return template
    .replaceAll("{name}", name)
    .replaceAll("{state}", state)
    .replaceAll("{entity_id}", rule.entityId);
}

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/** Most severe first; equal severities keep their order. */
export function sortAlerts(alerts: ActiveAlert[]): ActiveAlert[] {
  return [...alerts].sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity]);
}

/**
 * Evaluate the enabled Home Assistant rules for one display, most severe
 * first. Uptime Kuma rules are evaluated on the server (see uptime.ts).
 */
export function evaluateAlerts(
  rules: AlertRule[],
  displayId: string,
  states: Record<string, EntityStateLike>,
): ActiveAlert[] {
  const active: ActiveAlert[] = [];
  for (const rule of rules) {
    if (rule.uptimeKuma || !rule.enabled || !rule.entityId || !rule.displays.includes(displayId)) continue;
    const entity = states[rule.entityId];
    if (ruleMatches(rule, entity)) {
      active.push({
        ruleId: rule.id,
        severity: rule.severity,
        message: renderAlertMessage(rule, entity),
        sound: rule.sound,
        repeatSec: rule.repeatSec,
        volume: rule.volume,
      });
    }
  }
  return sortAlerts(active);
}
