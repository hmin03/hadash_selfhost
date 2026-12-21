import type { Connection, HassEntities } from "home-assistant-js-websocket";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { hsCss, hsToWheel, kelvinToRgb, lightActions as act, readLight, wheelToHs } from "./light.js";
import "./light.css";

/** The sheet closes itself after this long without a touch. */
const IDLE_CLOSE_MS = 60_000;
/** While dragging, send at most this often so the light follows without flooding it. */
const SEND_EVERY_MS = 300;
/** Keep showing what was picked for this long while Home Assistant catches up. */
const HOLD_MS = 2_500;

const SWATCHES: [number, number][] = [
  [0, 100],
  [25, 100],
  [50, 100],
  [120, 90],
  [180, 90],
  [225, 100],
  [275, 85],
  [320, 75],
];
const WHITES = [
  { label: "Warm", kelvin: 2700 },
  { label: "Neutral", kelvin: 4000 },
  { label: "Daylight", kelvin: 5500 },
];

/** Effect names that mean "no effect". */
const NO_EFFECT = new Set(["none", "off", "solid"]);

const run = (p: Promise<unknown> | undefined) => void p?.catch(() => {});

/** A value the user is changing: shown instead of Home Assistant's until HA reports it (or a moment passes). */
function useHeld<T>(live: T): [T, (v: T) => void] {
  const [held, setHeld] = useState<{ v: T; at: number } | null>(null);
  useEffect(() => {
    if (!held) return;
    const t = setTimeout(() => setHeld(null), Math.max(0, held.at + HOLD_MS - Date.now()));
    return () => clearTimeout(t);
  }, [held]);
  return [held ? held.v : live, (v: T) => setHeld({ v, at: Date.now() })];
}

/** Calls fn now, or at the end of the current window, with the newest value. */
function useThrottle<T>(fn: (v: T) => void) {
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const next = useRef<T>();
  const sent = useRef<string>();
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => () => clearTimeout(timer.current), []);
  const send = (v: T) => {
    // A tap sends on press and again on release; skip the repeat.
    const key = JSON.stringify(v);
    const repeat = key === sent.current && Date.now() - last.current < 1_000;
    last.current = Date.now();
    if (repeat) return;
    sent.current = key;
    fnRef.current(v);
  };
  return (v: T, now = false) => {
    next.current = v;
    const wait = SEND_EVERY_MS - (Date.now() - last.current);
    if (now || wait <= 0) {
      clearTimeout(timer.current);
      timer.current = undefined;
      send(v);
    } else if (!timer.current) {
      timer.current = setTimeout(() => {
        timer.current = undefined;
        send(next.current as T);
      }, wait);
    }
  };
}

/** A thick touch slider: drag anywhere on the track. `value` is 0-1. */
function Slider(props: {
  label: string;
  value: number;
  valueText: string;
  track: string;
  fill?: string;
  disabled?: boolean;
  onInput: (v: number) => void;
  onCommit: (v: number) => void;
  step?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const at = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const step = props.step ?? 0.05;
  const v = Math.max(0, Math.min(1, props.value));
  return (
    <div class="lt-row">
      <span class="lt-row-label">
        {props.label} <strong>{props.valueText}</strong>
      </span>
      <div
        ref={ref}
        class={`lt-slider ${props.disabled ? "is-disabled" : ""}`}
        style={{ "--lt-track": props.track }}
        role="slider"
        tabIndex={props.disabled ? -1 : 0}
        aria-label={props.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        aria-valuetext={props.valueText}
        aria-disabled={props.disabled}
        onPointerDown={(e) => {
          if (props.disabled) return;
          dragging.current = true;
          ref.current!.setPointerCapture(e.pointerId);
          props.onInput(at(e));
        }}
        onPointerMove={(e) => dragging.current && props.onInput(at(e))}
        onPointerUp={(e) => {
          if (!dragging.current) return;
          dragging.current = false;
          props.onCommit(at(e));
        }}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e) => {
          if (props.disabled) return;
          const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? step : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -step : 0;
          if (!d) return;
          e.preventDefault();
          props.onCommit(Math.max(0, Math.min(1, v + d)));
        }}
      >
        {props.fill && <div class="lt-slider-fill" style={{ width: `${v * 100}%`, background: props.fill }} />}
        {/* Inset so the thumb stays inside the track at the ends. */}
        <div class="lt-slider-thumb" style={{ left: `calc(0.6rem + ${v} * (100% - 1.2rem))` }} />
      </div>
    </div>
  );
}

/** A hue/saturation wheel: hue around the rim, white in the middle. */
function ColorWheel(props: { hs: [number, number] | null; disabled?: boolean; onInput: (h: number, s: number) => void; onCommit: (h: number, s: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const at = (e: PointerEvent): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return wheelToHs(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width / 2);
  };
  const dot = props.hs ? hsToWheel(props.hs[0], props.hs[1]) : null;
  return (
    <div
      ref={ref}
      class={`lt-wheel ${props.disabled ? "is-disabled" : ""}`}
      role="group"
      aria-label="Colour wheel"
      onPointerDown={(e) => {
        if (props.disabled) return;
        dragging.current = true;
        ref.current!.setPointerCapture(e.pointerId);
        props.onInput(...at(e));
      }}
      onPointerMove={(e) => dragging.current && props.onInput(...at(e))}
      onPointerUp={(e) => {
        if (!dragging.current) return;
        dragging.current = false;
        props.onCommit(...at(e));
      }}
      onPointerCancel={() => (dragging.current = false)}
    >
      {dot && props.hs && (
        <span class="lt-wheel-dot" style={{ left: `${50 + dot.x * 100}%`, top: `${50 + dot.y * 100}%`, background: hsCss(props.hs[0], props.hs[1]) }} />
      )}
    </div>
  );
}

function Section(props: { title: string; children: ComponentChildren }) {
  return (
    <section class="lt-section">
      <h3 class="lt-row-label">{props.title}</h3>
      {props.children}
    </section>
  );
}

const rgbCss = ([r, g, b]: [number, number, number]) => `rgb(${r} ${g} ${b})`;

/**
 * Light controls, opened by a long press on a light tile. Shows only what the
 * light supports: brightness, colour temperature, a colour wheel, the white
 * channel, and effects.
 */
export function LightPanel(props: { entityId: string; name: string; entities: HassEntities; conn: Connection | null; onClose: () => void }) {
  const { conn, onClose } = props;
  const l = readLight(props.entityId, props.entities);
  const [poke, setPoke] = useState(0);
  const armed = useRef(false);
  const disabled = !conn || l.unavailable;

  const [brightness, holdBrightness] = useHeld(l.brightness);
  const [kelvin, holdKelvin] = useHeld(l.kelvin);
  const [hs, holdHs] = useHeld(l.hs);
  const [effect, holdEffect] = useHeld(l.effect);
  const [on, holdOn] = useHeld(l.on);

  const hasWhite = l.temp !== null || l.canWhite;
  const [tab, setTab] = useState<"white" | "color">(l.mode ?? (l.canColor && !hasWhite ? "color" : "white"));
  // Follow the light when something else changes its mode.
  useEffect(() => {
    if (l.mode) setTab(l.mode);
  }, [l.mode]);

  useEffect(() => {
    const timer = setTimeout(onClose, IDLE_CLOSE_MS);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, poke]);

  const sendBrightness = useThrottle<number>((pct) => conn && run(act.setBrightness(conn, l, pct)));
  const sendKelvin = useThrottle<number>((k) => conn && run(act.setKelvin(conn, l, k)));
  const sendHs = useThrottle<[number, number]>(([h, s]) => conn && run(act.setHs(conn, l, h, s)));

  const pct = (f: number) => Math.max(1, Math.round(f * 100));
  const kOf = (f: number) => (l.temp ? Math.round((l.temp.min + f * (l.temp.max - l.temp.min)) / 50) * 50 : 0);

  const setBrightness = (f: number, now = false) => {
    holdBrightness(pct(f));
    holdOn(true);
    sendBrightness(pct(f), now);
  };
  const setKelvin = (k: number, now = false) => {
    holdKelvin(k);
    holdHs(null);
    holdOn(true);
    sendKelvin(k, now);
  };
  const setHs = (h: number, s: number, now = false) => {
    holdHs([h, s]);
    holdKelvin(null);
    holdOn(true);
    sendHs([h, s], now);
  };

  const glow = !on
    ? null
    : hs
      ? hsCss(hs[0], hs[1])
      : kelvin !== null
        ? rgbCss(kelvinToRgb(kelvin))
        : l.glow ?? "#ffd27a";
  const tempTrack = l.temp
    ? `linear-gradient(to right, ${[0, 0.25, 0.5, 0.75, 1].map((f) => rgbCss(kelvinToRgb(l.temp!.min + f * (l.temp!.max - l.temp!.min)))).join(", ")})`
    : "";
  const whites = l.temp ? WHITES.filter((w) => w.kelvin >= l.temp!.min && w.kelvin <= l.temp!.max) : [];

  return (
    <div
      class="ev-backdrop lt-backdrop"
      // The finger lifting from the long press that opened the sheet can send a click to whatever is under it now.
      // Ignore clicks until a touch starts inside the sheet or its backdrop.
      onPointerDownCapture={() => (armed.current = true)}
      onClickCapture={(e) => {
        if (armed.current) return;
        e.stopPropagation();
        e.preventDefault();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <article
        class={`ev-sheet lt-sheet ${on ? "is-on" : ""}`}
        style={glow ? { "--lt-glow": glow } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={`${props.name} controls`}
        onPointerDown={() => setPoke((n) => n + 1)}
      >
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div class="lt-head">
          <button
            type="button"
            class={`lt-power ${on ? "is-on" : ""}`}
            role="switch"
            aria-checked={on}
            aria-label={`${props.name} power`}
            disabled={disabled}
            onClick={() => {
              if (!conn) return;
              holdOn(!on);
              run(act.toggle(conn, { ...l, on }));
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 21h6M10 17.5h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />
            </svg>
          </button>
          <div class="lt-head-text">
            <h2 class="ev-sheet-title">{props.name}</h2>
            <span class="lt-state">
              {l.unavailable ? "Offline" : !on ? "Off" : brightness !== null ? `On · ${brightness}%` : "On"}
              {on && effect && !NO_EFFECT.has(effect.toLowerCase()) ? ` · ${effect}` : ""}
            </span>
          </div>
        </div>

        {l.canDim && (
          <Slider
            label="Brightness"
            value={on && brightness !== null ? brightness / 100 : 0}
            valueText={on && brightness !== null ? `${brightness}%` : "Off"}
            track="color-mix(in srgb, currentColor 12%, transparent)"
            fill={`linear-gradient(to right, color-mix(in srgb, ${glow ?? "#ffd27a"} 35%, #000), ${glow ?? "#ffd27a"})`}
            disabled={disabled}
            step={0.1}
            onInput={(f) => setBrightness(f)}
            onCommit={(f) => setBrightness(f, true)}
          />
        )}

        {hasWhite && l.canColor && (
          <div class="lt-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "white"} class={tab === "white" ? "is-on" : ""} onClick={() => setTab("white")}>
              White
            </button>
            <button type="button" role="tab" aria-selected={tab === "color"} class={tab === "color" ? "is-on" : ""} onClick={() => setTab("color")}>
              Colour
            </button>
          </div>
        )}

        {hasWhite && (tab === "white" || !l.canColor) && (
          <div class="lt-white">
            {l.temp && (
              <Slider
                label="Warmth"
                value={kelvin !== null ? (kelvin - l.temp.min) / (l.temp.max - l.temp.min) : 0.5}
                valueText={kelvin !== null ? `${kelvin} K` : ""}
                track={tempTrack}
                disabled={disabled}
                onInput={(f) => setKelvin(kOf(f))}
                onCommit={(f) => setKelvin(kOf(f), true)}
              />
            )}
            {(whites.length > 0 || l.canWhite) && (
              <div class="lt-chips">
                {whites.map((w) => (
                  <button
                    key={w.label}
                    type="button"
                    class={`lt-chip ${kelvin !== null && Math.abs(kelvin - w.kelvin) < 150 ? "is-on" : ""}`}
                    disabled={disabled}
                    onClick={() => setKelvin(w.kelvin, true)}
                  >
                    <span class="lt-chip-dot" style={{ background: rgbCss(kelvinToRgb(w.kelvin)) }} />
                    {w.label}
                  </button>
                ))}
                {l.canWhite && (
                  <button
                    type="button"
                    class="lt-chip"
                    disabled={disabled}
                    onClick={() => {
                      if (!conn) return;
                      holdHs(null);
                      holdOn(true);
                      run(act.setWhite(conn, l));
                    }}
                  >
                    <span class="lt-chip-dot" style={{ background: "#fff" }} />
                    Pure white
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {l.canColor && (tab === "color" || !hasWhite) && (
          <div class="lt-color">
            <ColorWheel hs={on ? hs : null} disabled={disabled} onInput={(h, s) => setHs(h, s)} onCommit={(h, s) => setHs(h, s, true)} />
            <div class="lt-swatches">
              {SWATCHES.map(([h, s]) => (
                <button
                  key={h}
                  type="button"
                  class={`lt-swatch ${hs && Math.abs(hs[0] - h) < 8 && Math.abs(hs[1] - s) < 10 ? "is-on" : ""}`}
                  style={{ background: hsCss(h, s) }}
                  aria-label={`Colour ${h}°`}
                  disabled={disabled}
                  onClick={() => setHs(h, s, true)}
                />
              ))}
            </div>
          </div>
        )}

        {l.effects.length > 0 && (
          <Section title="Effects">
            <div class="lt-chips lt-effects">
              {l.effects.map((fx) => (
                <button
                  key={fx}
                  type="button"
                  class={`lt-chip ${on && effect === fx ? "is-on" : ""}`}
                  disabled={disabled}
                  onClick={() => {
                    if (!conn) return;
                    holdEffect(fx);
                    holdOn(true);
                    run(act.setEffect(conn, l, fx));
                  }}
                >
                  {fx}
                </button>
              ))}
            </div>
          </Section>
        )}
      </article>
    </div>
  );
}
