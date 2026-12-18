import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { moveRange, moveTarget, readThermostat, thermostatActions as act, type Option, type Thermostat } from "./climate.js";
import "./climate.css";

/** Which thermostat's controls are open, if any. */
export function useClimatePanel(): { open: string | null; show: (entityId: string) => void; close: () => void } {
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return { open, show: setOpen, close };
}

/** Setpoint taps are gathered for this long, then sent as one change. */
const SEND_AFTER_MS = 800;
/** The sheet closes itself after this long without a tap. */
const IDLE_CLOSE_MS = 60_000;

const fmt = (v: number | null, step: number) => (v === null ? "--" : step < 1 ? v.toFixed(1) : String(Math.round(v)));

/**
 * Setpoints the user is still tapping. Shown instead of Home Assistant's
 * values until the change is sent and HA catches up, so quick taps add up.
 */
function usePendingSetpoints(conn: Connection | null, t: Thermostat) {
  const [pending, setPending] = useState<{ target?: number; low?: number; high?: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef(t);
  latest.current = t;

  // Drop the pending values once Home Assistant reports them (or the mode changed under us).
  useEffect(() => {
    if (!pending || timer.current) return;
    const done =
      (pending.target === undefined || pending.target === t.target) &&
      (pending.low === undefined || pending.low === t.low) &&
      (pending.high === undefined || pending.high === t.high);
    if (done) setPending(null);
  }, [t.target, t.low, t.high, pending]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const queue = (next: { target?: number; low?: number; high?: number }) => {
    setPending(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      const cur = latest.current;
      if (!conn) return;
      const p =
        next.target !== undefined ? act.setTarget(conn, cur, next.target) : act.setRange(conn, cur, next.low!, next.high!);
      // If HA refuses, show its values again.
      p.catch(() => setPending(null));
      // Don't hold stale numbers forever if HA never echoes them back.
      setTimeout(() => setPending((v) => (v === next ? null : v)), 10_000);
    }, SEND_AFTER_MS);
  };

  return {
    target: pending?.target ?? t.target,
    low: pending?.low ?? t.low,
    high: pending?.high ?? t.high,
    queue,
    busy: pending !== null,
  };
}

function Choices(props: { kind: string; label: string; options: Option[]; value: string | null; onPick: (v: string) => void; disabled?: boolean }) {
  return (
    <div class="clm-row">
      <span class="clm-row-label">{props.label}</span>
      <div class="clm-choices" role="radiogroup" aria-label={props.label}>
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={o.value === props.value}
            class={`clm-choice ${o.value === props.value ? "is-on" : ""} clm-${props.kind}-${o.value}`}
            disabled={props.disabled}
            onClick={() => o.value !== props.value && props.onPick(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Stepper(props: { label: string; value: string; unit: string; onStep: (delta: number) => void; step: number; kind?: string; disabled?: boolean }) {
  return (
    <div class={`clm-set ${props.kind ? `clm-set--${props.kind}` : ""}`}>
      <span class="clm-set-label">{props.label}</span>
      <div class="clm-set-row">
        <button type="button" class="clm-step" disabled={props.disabled} onClick={() => props.onStep(-props.step)} aria-label={`Lower ${props.label}`}>
          −
        </button>
        <span class="clm-set-value">
          {props.value}
          <small>{props.unit}</small>
        </span>
        <button type="button" class="clm-step" disabled={props.disabled} onClick={() => props.onStep(props.step)} aria-label={`Raise ${props.label}`}>
          +
        </button>
      </div>
    </div>
  );
}

/**
 * Thermostat controls: mode, setpoints (both heat and cool in auto), fan,
 * comfort setting and resume schedule, plus target humidity and fan minimum
 * runtime when the thermostat has them. Laid out for ecobee, works for any
 * Home Assistant climate entity.
 */
export function ClimatePanel(props: { entityId: string; name: string; entities: HassEntities; conn: Connection | null; onClose: () => void }) {
  const { conn, onClose } = props;
  const t = readThermostat(props.entityId, props.entities);
  const sp = usePendingSetpoints(conn, t);
  const [poke, setPoke] = useState(0);
  const deg = t.unit.replace(/[^°]/g, "") || "°";
  const off = t.mode === "off";
  const disabled = !conn || t.unavailable;
  const run = (p: Promise<unknown> | undefined) => void p?.catch(() => {});

  useEffect(() => {
    const timer = setTimeout(onClose, IDLE_CLOSE_MS);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, poke]);

  const ranged = t.mode === "heat_cool" && t.low !== null && t.high !== null;
  const status = [t.action, t.hold].filter(Boolean).join(" · ");

  return (
    <div class="ev-backdrop clm-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article class={`ev-sheet clm-sheet clm-sheet--${t.mode}`} role="dialog" aria-modal="true" aria-label={`${props.name} thermostat`} onClick={() => setPoke((n) => n + 1)}>
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title">{props.name}</h2>

        <div class="clm-now">
          <span class="clm-now-temp">
            {fmt(t.current, t.step)}
            <small>{deg}</small>
          </span>
          <span class="clm-now-facts">
            <span>Inside now</span>
            {t.humidity !== null && <span>{Math.round(t.humidity)}% humidity</span>}
            {status && <span class="clm-now-status">{t.unavailable ? "Offline" : status}</span>}
            {t.equipment && <span class="clm-now-equip">Running: {t.equipment}</span>}
          </span>
        </div>

        {!off && (
          <div class="clm-sets">
            {ranged ? (
              <>
                <Stepper
                  label="Heat to"
                  kind="heat"
                  value={fmt(sp.low, t.step)}
                  unit={deg}
                  step={t.step}
                  disabled={disabled}
                  onStep={(d) => {
                    const r = moveRange(t, sp.low!, sp.high!, "low", d);
                    sp.queue(r);
                  }}
                />
                <Stepper
                  label="Cool to"
                  kind="cool"
                  value={fmt(sp.high, t.step)}
                  unit={deg}
                  step={t.step}
                  disabled={disabled}
                  onStep={(d) => {
                    const r = moveRange(t, sp.low!, sp.high!, "high", d);
                    sp.queue(r);
                  }}
                />
              </>
            ) : (
              sp.target !== null && (
                <Stepper
                  label={t.mode === "cool" ? "Cool to" : t.mode === "heat" ? "Heat to" : "Set to"}
                  kind={t.mode}
                  value={fmt(sp.target, t.step)}
                  unit={deg}
                  step={t.step}
                  disabled={disabled}
                  onStep={(d) => {
                    sp.queue({ target: moveTarget(t, sp.target!, d) });
                  }}
                />
              )
            )}
          </div>
        )}

        {t.modes.length > 1 && <Choices kind="mode" label="Mode" options={t.modes} value={t.mode} disabled={disabled} onPick={(m) => conn && run(act.setMode(conn, t, m))} />}

        {t.comfort && t.comfort.options.length > 0 && (
          <Choices kind="comfort" label="Comfort" options={t.comfort.options} value={t.comfort.current} disabled={disabled} onPick={(c) => conn && run(act.setComfort(conn, t, c))} />
        )}

        {t.fanModes.length > 1 && <Choices kind="fan" label="Fan" options={t.fanModes} value={t.fanMode} disabled={disabled} onPick={(f) => conn && run(act.setFan(conn, t, f))} />}

        {(t.fanMinOnTime !== null || t.targetHumidity !== null) && (
          <div class="clm-sets clm-sets--small">
            {t.fanMinOnTime !== null && (
              <Stepper
                label="Fan min. per hour"
                value={String(t.fanMinOnTime)}
                unit=" min"
                step={5}
                disabled={disabled}
                onStep={(d) => conn && run(act.setFanMinOnTime(conn, t, t.fanMinOnTime! + d))}
              />
            )}
            {t.targetHumidity !== null && (
              <Stepper
                label="Humidify to"
                value={String(Math.round(t.targetHumidity))}
                unit="%"
                step={5}
                disabled={disabled}
                onStep={(d) => conn && run(act.setHumidity(conn, t, t.targetHumidity! + d))}
              />
            )}
          </div>
        )}

        {t.resume && (
          <button type="button" class="clm-resume" disabled={disabled} onClick={() => conn && run(act.resume(conn, t))}>
            Resume schedule
          </button>
        )}
      </article>
    </div>
  );
}
