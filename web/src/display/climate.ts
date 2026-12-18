import { callService, type Connection, type HassEntities } from "home-assistant-js-websocket";
import { thermostatCompanions } from "../../../shared/thermostat.js";

/** Climate entity features we read (Home Assistant's ClimateEntityFeature bits). */
const FEATURE_TARGET_RANGE = 2;
const FEATURE_TARGET_HUMIDITY = 4;

/** Where an ecobee's state came from: the ecobee cloud integration, or HomeKit Device. */
export type EcobeeSource = "ecobee" | "homekit" | null;

export interface Option {
  value: string;
  label: string;
}

/** Everything the thermostat sheet shows, read from Home Assistant state. */
export interface Thermostat {
  entityId: string;
  ecobee: EcobeeSource;
  unavailable: boolean;
  unit: string;
  step: number;
  min: number;
  max: number;
  /** Smallest gap kept between the heat and cool setpoints in heat/cool mode. */
  gap: number;
  current: number | null;
  humidity: number | null;
  /** What the equipment is doing right now, e.g. "Heating". */
  action: string | null;
  /** ecobee cloud integration only: equipment running, e.g. "Heat pump, Fan". */
  equipment: string | null;
  mode: string;
  modes: Option[];
  /** Single setpoint (heat or cool mode). */
  target: number | null;
  /** Heat/cool setpoints (auto mode). */
  low: number | null;
  high: number | null;
  fanMode: string | null;
  fanModes: Option[];
  /** ecobee cloud integration only: minimum fan minutes per hour. */
  fanMinOnTime: number | null;
  targetHumidity: number | null;
  minHumidity: number;
  maxHumidity: number;
  /** Comfort setting (Home / Away / Sleep and any custom ones). */
  comfort: { current: string | null; options: Option[]; selectId: string | null } | null;
  /** A hold or vacation that overrides the schedule, when Home Assistant says so. */
  hold: string | null;
  /** How to go back to the schedule, if this thermostat can. */
  resume: { kind: "ecobee" } | { kind: "button"; entityId: string } | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const ACTION_LABELS: Record<string, string> = {
  heating: "Heating",
  cooling: "Cooling",
  idle: "Idle",
  off: "Off",
  fan: "Fan only",
  drying: "Drying",
  preheating: "Preheating",
  defrosting: "Defrosting",
};

function modeLabel(mode: string, all: string[]): string {
  if (mode === "heat_cool") return all.includes("auto") ? "Heat/Cool" : "Auto";
  if (mode === "fan_only") return "Fan";
  return titleCase(mode);
}

/** Presets the ecobee integration reports for holds rather than comfort settings. */
const HOLD_PRESETS: Record<string, string> = {
  temp: "Temperature hold",
  vacation: "Vacation",
  away_indefinitely: "Away until resumed",
  next_transition: "Hold until next change",
  indefinite: "Hold until resumed",
};

function comfortLabel(value: string): string {
  if (value === "away_indefinitely") return "Away (hold)";
  return titleCase(value);
}

/** "heatPump,compCool1,fan" → "Heat pump, Comp cool 1, Fan". */
export function describeEquipment(raw: string): string {
  return raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => titleCase(p.replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase()))
    .join(", ");
}

export function readThermostat(entityId: string, entities: HassEntities): Thermostat {
  const entity = entities[entityId];
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const unit = (a.temperature_unit as string | undefined) ?? (a.unit_of_measurement as string | undefined) ?? "°F";
  const celsius = /C/.test(unit);
  const features = num(a.supported_features) ?? 0;

  const companions = thermostatCompanions(entityId);
  const select = companions ? entities[companions.comfortSelect] : undefined;
  const clearHold = companions ? entities[companions.clearHold] : undefined;
  const cloud = "equipment_running" in a || "fan_min_on_time" in a || "climate_mode" in a;
  const ecobee: EcobeeSource = cloud ? "ecobee" : select || clearHold ? "homekit" : null;

  const rawModes = strs(a.hvac_modes);
  const presets = strs(a.preset_modes);
  const preset = typeof a.preset_mode === "string" ? a.preset_mode : null;

  let comfort: Thermostat["comfort"] = null;
  const selectOptions = strs(select?.attributes.options);
  if (select && selectOptions.length) {
    comfort = {
      current: select.state in { unavailable: 1, unknown: 1 } ? null : select.state,
      options: selectOptions.map((o) => ({ value: o, label: comfortLabel(o) })),
      selectId: companions!.comfortSelect,
    };
  } else if (presets.length) {
    const choices = presets.filter((p) => p !== "none" && !(p in HOLD_PRESETS && p !== "away_indefinitely"));
    comfort = {
      current: preset && choices.includes(preset) ? preset : null,
      options: choices.map((p) => ({ value: p, label: comfortLabel(p) })),
      selectId: null,
    };
  }

  const hold = preset && preset in HOLD_PRESETS ? HOLD_PRESETS[preset]! : null;
  const resume: Thermostat["resume"] = cloud
    ? { kind: "ecobee" }
    : clearHold && companions
      ? { kind: "button", entityId: companions.clearHold }
      : null;

  const action = typeof a.hvac_action === "string" ? (ACTION_LABELS[a.hvac_action] ?? titleCase(a.hvac_action)) : null;
  const equipment = typeof a.equipment_running === "string" && a.equipment_running ? describeEquipment(a.equipment_running) : null;
  const ranged = (features & FEATURE_TARGET_RANGE) !== 0 || num(a.target_temp_low) !== null;

  return {
    entityId,
    ecobee,
    unavailable: state === "unavailable" || state === "unknown",
    unit,
    step: num(a.target_temp_step) ?? (celsius ? 0.5 : 1),
    min: num(a.min_temp) ?? (celsius ? 7 : 45),
    max: num(a.max_temp) ?? (celsius ? 35 : 95),
    // ecobee keeps heat and cool apart by its "heat/cool min delta", 5°F out of the box.
    gap: ecobee ? (celsius ? 3 : 5) : celsius ? 1 : 2,
    current: num(a.current_temperature),
    humidity: num(a.current_humidity),
    action,
    equipment,
    mode: state,
    modes: rawModes.map((m) => ({ value: m, label: modeLabel(m, rawModes) })),
    target: num(a.temperature),
    low: ranged ? num(a.target_temp_low) : null,
    high: ranged ? num(a.target_temp_high) : null,
    fanMode: typeof a.fan_mode === "string" ? a.fan_mode : null,
    fanModes: strs(a.fan_modes).map((f) => ({ value: f, label: titleCase(f) })),
    fanMinOnTime: num(a.fan_min_on_time),
    targetHumidity: (features & FEATURE_TARGET_HUMIDITY) !== 0 ? num(a.humidity) : null,
    minHumidity: num(a.min_humidity) ?? 0,
    maxHumidity: num(a.max_humidity) ?? 100,
    comfort,
    hold,
    resume,
  };
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * New heat/cool setpoints after moving one of them, kept inside the
 * thermostat's limits and at least `gap` apart (the other one moves out of
 * the way, the way ecobee's own screen behaves).
 */
export function moveRange(t: Pick<Thermostat, "min" | "max" | "gap" | "step">, low: number, high: number, which: "low" | "high", delta: number) {
  if (which === "low") {
    const l = clamp(roundTo(low + delta, t.step), t.min, t.max - t.gap);
    return { low: l, high: Math.max(high, l + t.gap) };
  }
  const h = clamp(roundTo(high + delta, t.step), t.min + t.gap, t.max);
  return { low: Math.min(low, h - t.gap), high: h };
}

export function moveTarget(t: Pick<Thermostat, "min" | "max" | "step">, target: number, delta: number) {
  return clamp(roundTo(target + delta, t.step), t.min, t.max);
}

const target = (t: Thermostat) => ({ entity_id: t.entityId });

export const thermostatActions = {
  setMode: (conn: Connection, t: Thermostat, mode: string) => callService(conn, "climate", "set_hvac_mode", { hvac_mode: mode }, target(t)),
  setTarget: (conn: Connection, t: Thermostat, temperature: number) =>
    callService(conn, "climate", "set_temperature", { temperature }, target(t)),
  setRange: (conn: Connection, t: Thermostat, low: number, high: number) =>
    callService(conn, "climate", "set_temperature", { target_temp_low: low, target_temp_high: high }, target(t)),
  setFan: (conn: Connection, t: Thermostat, mode: string) => callService(conn, "climate", "set_fan_mode", { fan_mode: mode }, target(t)),
  setHumidity: (conn: Connection, t: Thermostat, humidity: number) =>
    callService(conn, "climate", "set_humidity", { humidity: clamp(Math.round(humidity), t.minHumidity, t.maxHumidity) }, target(t)),
  setComfort: (conn: Connection, t: Thermostat, value: string) =>
    t.comfort?.selectId
      ? callService(conn, "select", "select_option", { option: value }, { entity_id: t.comfort.selectId })
      : callService(conn, "climate", "set_preset_mode", { preset_mode: value }, target(t)),
  resume: (conn: Connection, t: Thermostat) => {
    if (!t.resume) return Promise.resolve();
    return t.resume.kind === "ecobee"
      ? callService(conn, "ecobee", "resume_program", { entity_id: t.entityId, resume_all: true })
      : callService(conn, "button", "press", undefined, { entity_id: t.resume.entityId });
  },
  setFanMinOnTime: (conn: Connection, t: Thermostat, minutes: number) =>
    callService(conn, "ecobee", "set_fan_min_on_time", { entity_id: t.entityId, fan_min_on_time: clamp(Math.round(minutes), 0, 55) }),
};
