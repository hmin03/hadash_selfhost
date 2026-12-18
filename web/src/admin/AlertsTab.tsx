import type { AlertOperator, AlertRule, AlertSeverity, DisplayConfig } from "../../../shared/types.js";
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
          <select value={r.severity} onChange={(e) => set({ severity: (e.target as HTMLSelectElement).value as AlertSeverity })}>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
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
