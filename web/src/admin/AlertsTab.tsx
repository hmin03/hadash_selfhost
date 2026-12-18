import {
  ALERT_REPEATS,
  ALERT_SOUNDS,
  DEFAULT_CRITICAL_SOUND,
  type AlertOperator,
  type AlertRule,
  type AlertSeverity,
  type AlertSound,
  type DisplayConfig,
} from "../../../shared/types.js";
import { playSound, SOUND_LABELS, unlockAudio } from "../lib/sounds.js";
import type { Catalog } from "./api.js";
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

function newRule(displays: DisplayConfig[]): AlertRule {
  return {
    id: `rule_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    enabled: true,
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

function RuleEditor(props: {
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
        <input class="rule-name" placeholder="Rule name, e.g. Roborock error" value={r.name} onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} />
        <label class="check">
          <input type="checkbox" checked={r.enabled} onChange={(e) => set({ enabled: (e.target as HTMLInputElement).checked })} />
          Enabled
        </label>
        <button type="button" class="btn-danger" onClick={props.onDelete}>Delete</button>
      </div>

      <div class="rule-when">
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
      </div>

      <div class="grid2">
        <label class="field">
          <span class="field-label">Message</span>
          <input placeholder="{name}: {state}" value={r.message} onInput={(e) => set({ message: (e.target as HTMLInputElement).value })} />
          <span class="muted">Placeholders: {"{name}"}, {"{state}"}, {"{entity_id}"}</span>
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
  onChange: (r: AlertRule[]) => void;
}) {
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
          displays={props.displays}
          catalog={props.catalog}
          onChange={(nr) => props.onChange(props.rules.map((x) => (x.id === nr.id ? nr : x)))}
          onDelete={() => props.onChange(props.rules.filter((x) => x.id !== r.id))}
        />
      ))}
      <button type="button" class="add-rule" onClick={() => props.onChange([...props.rules, newRule(props.displays)])}>
        + Add alert rule
      </button>
    </div>
  );
}
