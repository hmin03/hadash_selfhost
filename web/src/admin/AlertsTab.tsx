import { useEffect, useState } from "preact/hooks";
import {
  ALERT_REPEATS,
  ALERT_SOUNDS,
  DEFAULT_CRITICAL_SOUND,
  type AlertOperator,
  type AlertRule,
  type AlertSeverity,
  type AlertSound,
  type DisplayConfig,
  type UptimeKumaConnection,
  type UptimeKumaWatch,
} from "../../../shared/types.js";
import { sameMonitor, type UptimeMonitor } from "../../../shared/uptime.js";
import { playSound, SOUND_LABELS, unlockAudio } from "../lib/sounds.js";
import { api, type Catalog } from "./api.js";
import { EntitySelect } from "./EntityPicker.js";

const OPERATORS: Record<AlertOperator, string> = {
  eq: "is",
  neq: "is not",
  in: "is one of",
  not_in: "is none of",
  gt: "is above",
  lt: "is below",
  unavailable: "is unavailable",
};

const REPEAT_LABELS: Record<number, string> = {
  0: "Play once",
  15: "Every 15 seconds",
  30: "Every 30 seconds",
  60: "Every minute",
  300: "Every 5 minutes",
};

async function preview(sound: AlertSound, volume: number) {
  // The click is a user gesture, so the browser lets audio start here.
  if (await unlockAudio()) playSound(sound, volume);
}

/** Switching to Critical turns on an alarm sound, unless one is already chosen. */
function withSeverity(r: AlertRule, severity: AlertSeverity): Partial<AlertRule> {
  if (severity === "critical" && r.severity !== "critical" && r.sound === "none") {
    return { severity, sound: DEFAULT_CRITICAL_SOUND, repeatSec: 30 };
  }
  return { severity };
}

function newRule(displays: DisplayConfig[], uptimeKuma: UptimeKumaWatch | null = null): AlertRule {
  return {
    id: `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    enabled: true,
    uptimeKuma,
    entityId: "",
    attribute: "",
    operator: "neq",
    value: "",
    message: "",
    severity: "warning",
    sound: "none",
    repeatSec: 0,
    volume: 80,
    displays: displays.map((d) => d.id),
  };
}

type Monitors = { list: UptimeMonitor[] | null; error: string };

/** Uptime Kuma's monitors, read with the connection as it's typed on the Connections tab. */
function useMonitors(conn: UptimeKumaConnection, enabled: boolean): Monitors {
  const [state, setState] = useState<Monitors>({ list: null, error: "" });
  useEffect(() => {
    if (!enabled) return;
    if (!conn.url) {
      setState({ list: null, error: "Uptime Kuma isn't set up yet. Add it under Connections." });
      return;
    }
    let cancelled = false;
    setState({ list: null, error: "" });
    api
      .uptimeMonitors({ url: conn.url, token: conn.apiKey })
      .then((list) => !cancelled && setState({ list, error: "" }))
      .catch((e: Error) => !cancelled && setState({ list: null, error: e.message }));
    return () => {
      cancelled = true;
    };
  }, [conn.url, conn.apiKey, enabled]);
  return state;
}

/** Which Uptime Kuma monitors a rule watches. */
function MonitorPicker(props: { watch: UptimeKumaWatch; monitors: Monitors; onChange: (w: UptimeKumaWatch) => void }) {
  const w = props.watch;
  const { list, error } = props.monitors;
  const set = (patch: Partial<UptimeKumaWatch>) => props.onChange({ ...w, ...patch });
  const missing = list ? w.monitors.filter((p) => !list.some((m) => sameMonitor(p, m))) : w.monitors;
  return (
    <div class="field">
      <div class="rule-when">
        <span>When</span>
        <select value={w.allMonitors ? "all" : "some"} onChange={(e) => set({ allMonitors: (e.target as HTMLSelectElement).value === "all" })}>
          <option value="all">any Uptime Kuma monitor</option>
          <option value="some">one of these Uptime Kuma monitors</option>
        </select>
        <span>is down</span>
      </div>
      {error && <span class="bad">{error}</span>}
      {!w.allMonitors && (
        <div class="checks">
          {list?.map((m) => (
            <label key={m.id || m.name} class="check">
              <input
                type="checkbox"
                checked={w.monitors.some((p) => sameMonitor(p, m))}
                onChange={(e) =>
                  set({
                    monitors: (e.target as HTMLInputElement).checked
                      ? [...w.monitors, { id: m.id, name: m.name }]
                      : w.monitors.filter((p) => !sameMonitor(p, m)),
                  })
                }
              />
              {m.name}
              {m.type === "group" && <span class="muted">group</span>}
              {m.status !== "up" && <span class={m.status === "down" ? "bad" : "muted"}>{m.status}</span>}
            </label>
          ))}
          {/* Picks the list doesn't have: deleted or paused in Uptime Kuma, or the list didn't load. */}
          {missing.map((p) => (
            <label key={`missing:${p.id || p.name}`} class="check">
              <input type="checkbox" checked onChange={() => set({ monitors: w.monitors.filter((x) => x !== p) })} />
              {p.name}
              {list && <span class="muted">not found or paused</span>}
            </label>
          ))}
          {list?.length === 0 && missing.length === 0 && <span class="muted">Uptime Kuma has no active monitors.</span>}
        </div>
      )}
      <label class="check">
        <input type="checkbox" checked={w.alertUnreachable} onChange={(e) => set({ alertUnreachable: (e.target as HTMLInputElement).checked })} />
        Also alert when Uptime Kuma itself can't be reached
      </label>
    </div>
  );
}

function RuleEditor(props: {
  monitors: Monitors;
  rule: AlertRule;
  displays: DisplayConfig[];
  catalog: Catalog | null;
  onChange: (r: AlertRule) => void;
  onDelete: () => void;
}) {
  const r = props.rule;
  const set = (patch: Partial<AlertRule>) => props.onChange({ ...r, ...patch });
  return (
    <section class={`card rule ${r.enabled ? "" : "rule--off"}`}>
      <div class="rule-head">
        <input class="rule-name" placeholder={r.uptimeKuma ? "Rule name, e.g. Servers down" : "Rule name, e.g. Roborock error"} value={r.name} onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} />
        <label class="check">
          <input type="checkbox" checked={r.enabled} onChange={(e) => set({ enabled: (e.target as HTMLInputElement).checked })} />
          Enabled
        </label>
        <button type="button" class="btn-danger" onClick={props.onDelete}>Delete</button>
      </div>

      {r.uptimeKuma ? (
        <MonitorPicker watch={r.uptimeKuma} monitors={props.monitors} onChange={(uptimeKuma) => set({ uptimeKuma })} />
      ) : <div class="rule-when">
        <span>When</span>
        <EntitySelect catalog={props.catalog} value={r.entityId} onChange={(entityId) => set({ entityId })} placeholder="sensor.roborock_vacuum_error" />
        <input class="narrow" placeholder="attribute (optional)" value={r.attribute} onInput={(e) => set({ attribute: (e.target as HTMLInputElement).value })} />
        <select value={r.operator} onChange={(e) => set({ operator: (e.target as HTMLSelectElement).value as AlertOperator })}>
          {Object.entries(OPERATORS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {r.operator !== "unavailable" && (
          <input
            placeholder={r.operator === "in" || r.operator === "not_in" ? "value1, value2" : "value"}
            value={r.value}
            onInput={(e) => set({ value: (e.target as HTMLInputElement).value })}
          />
        )}
      </div>}

      <div class="grid2">
        <label class="field">
          <span class="field-label">Message</span>
          <input placeholder={r.uptimeKuma ? "{name} is down" : "{name}: {state}"} value={r.message} onInput={(e) => set({ message: (e.target as HTMLInputElement).value })} />
          <span class="muted">Placeholders: {"{name}"}, {"{state}"}{!r.uptimeKuma && <>, {"{entity_id}"}</>}</span>
        </label>
        <label class="field">
          <span class="field-label">Severity</span>
          <select value={r.severity} onChange={(e) => set(withSeverity(r, (e.target as HTMLSelectElement).value as AlertSeverity))}>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
        </label>
      </div>

      <div class="rule-sound">
        <label class="field">
          <span class="field-label">Sound</span>
          <span class="sound-pick">
            <select value={r.sound} onChange={(e) => set({ sound: (e.target as HTMLSelectElement).value as AlertSound })}>
              {ALERT_SOUNDS.map((s) => (
                <option key={s} value={s}>{SOUND_LABELS[s]}</option>
              ))}
            </select>
            <button type="button" disabled={r.sound === "none"} onClick={() => void preview(r.sound, r.volume)} title="Play this sound here">
              ▶ Preview
            </button>
          </span>
        </label>
        <label class="field">
          <span class="field-label">Repeat</span>
          <select
            value={String(r.repeatSec)}
            disabled={r.sound === "none"}
            onChange={(e) => set({ repeatSec: Number((e.target as HTMLSelectElement).value) })}
          >
            {ALERT_REPEATS.map((n) => (
              <option key={n} value={String(n)}>{n === 0 ? REPEAT_LABELS[n] : `${REPEAT_LABELS[n]} until silenced`}</option>
            ))}
          </select>
        </label>
        <label class="field">
          <span class="field-label">Volume {r.volume}%</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={r.volume}
            disabled={r.sound === "none"}
            onInput={(e) => set({ volume: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
      </div>

      <div class="field">
        <span class="field-label">Show on</span>
        <div class="checks">
          {props.displays.map((d) => (
            <label key={d.id} class="check">
              <input
                type="checkbox"
                checked={r.displays.includes(d.id)}
                onChange={(e) =>
                  set({
                    displays: (e.target as HTMLInputElement).checked
                      ? [...r.displays, d.id]
                      : r.displays.filter((x) => x !== d.id),
                  })
                }
              />
              {d.name}
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AlertsTab(props: {
  rules: AlertRule[];
  displays: DisplayConfig[];
  catalog: Catalog | null;
  uptimeKuma: UptimeKumaConnection;
  onChange: (r: AlertRule[]) => void;
}) {
  const monitors = useMonitors(props.uptimeKuma, props.rules.some((r) => r.uptimeKuma));
  const add = (rule: AlertRule) => props.onChange([...props.rules, rule]);
  return (
    <div class="cards">
      <p class="muted">
        An alert shows as a banner on the displays you pick while its condition is true, and clears by itself when it isn't.
        A sound plays when it comes on; with Repeat, it keeps playing until it clears or someone taps Silence on the display.
        Example: when <code>sensor.roborock_vacuum_error</code> is none of <code>none, unknown</code>, show “Roborock: {"{state}"}”.
      </p>
      {props.rules.map((r) => (
        <RuleEditor
          key={r.id}
          rule={r}
          monitors={monitors}
          displays={props.displays}
          catalog={props.catalog}
          onChange={(nr) => props.onChange(props.rules.map((x) => (x.id === nr.id ? nr : x)))}
          onDelete={() => props.onChange(props.rules.filter((x) => x.id !== r.id))}
        />
      ))}
      <div class="inline">
        <button type="button" class="add-rule" onClick={() => add(newRule(props.displays))}>
          + Add alert rule
        </button>
        <button
          type="button"
          class="add-rule"
          onClick={() => add(newRule(props.displays, { allMonitors: true, monitors: [], alertUnreachable: true }))}
        >
          + Add Uptime Kuma alert
        </button>
      </div>
    </div>
  );
}
