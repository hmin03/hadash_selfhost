import { weatherIcon, weatherScene, type FxLayer } from "../../../shared/weather.js";
import "./weather-fx.css";

/**
 * A light, CSS-only animation that sits behind a weather panel's content and
 * shows the current conditions: falling rain or snow, drifting clouds, sun
 * rays, twinkling stars, lightning, fog or wind.
 *
 * Put it as the first child of an element with the `wxfx-host` class. Each
 * theme picks a look with `look` and colours it with the --wxfx-* variables.
 * Everything animates transform and opacity only, with a few dozen elements
 * at most, so it stays cheap on tablets and the Pi. It hides itself when the
 * device asks for reduced motion.
 */
export type FxLook = "soft" | "pixel" | "cartoon" | "sketch" | "photo";

/** Repeatable pseudo-random numbers, so particles don't jump on re-render. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const COUNTS: Partial<Record<FxLayer, number>> = { rain: 18, heavy: 26, snow: 16, stars: 10, wind: 6 };

const CLOUD_SOFT = "M14 30h36a10 10 0 0 0 1.2-19.9A14 14 0 0 0 24.5 8.5 11 11 0 0 0 14 30z";
const CLOUD_PIXEL = "M8 30h48v-6h4v-8h-6v-4h-8V8H30v4h-8v6h-8v6H8z";
const BOLT = "M13 0 3 14h7l-4 12 13-16h-7l5-10z";

function Particles(props: { layer: "rain" | "heavy" | "snow" | "stars" | "wind"; seed: number }) {
  const r = rng(props.seed);
  const n = COUNTS[props.layer] ?? 10;
  const cls = props.layer === "heavy" ? "rain" : props.layer;
  const base = props.layer === "heavy" ? 0.55 : props.layer === "rain" ? 0.8 : props.layer === "snow" ? 7 : props.layer === "wind" ? 3.2 : 3;
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const dur = base * (0.75 + r() * 0.6);
        const style = {
          left: props.layer === "wind" ? undefined : `${((i + r()) / n) * 100}%`,
          top: props.layer === "stars" ? `${4 + r() * 70}%` : props.layer === "wind" ? `${8 + r() * 80}%` : undefined,
          animationDuration: `${dur.toFixed(2)}s`,
          animationDelay: `${(-r() * dur).toFixed(2)}s`,
          "--wxfx-s": (0.6 + r() * 0.7).toFixed(2),
        };
        return <i key={i} class={`wxfx-${cls}`} style={style} />;
      })}
    </>
  );
}

function Clouds(props: { look: FxLook; count: number; seed: number }) {
  const r = rng(props.seed);
  const d = props.look === "pixel" ? CLOUD_PIXEL : CLOUD_SOFT;
  return (
    <>
      {Array.from({ length: props.count }, (_, i) => {
        const dur = 38 + r() * 30;
        const style = {
          top: `${(i / props.count) * 55 + r() * 10}%`,
          animationDuration: `${dur.toFixed(1)}s`,
          animationDelay: `${(-((i + 0.3 + r() * 0.4) / props.count) * dur).toFixed(1)}s`,
          "--wxfx-s": (0.7 + r() * 0.6).toFixed(2),
        };
        return (
          <i key={i} class="wxfx-cloud" style={style}>
            <svg viewBox="0 0 64 32" shape-rendering={props.look === "pixel" ? "crispEdges" : undefined}>
              <path d={d} />
            </svg>
          </i>
        );
      })}
    </>
  );
}

/** True when sun.sun says the sun is down. */
export function isNightFromSun(entities: Record<string, { state: string } | undefined>): boolean {
  return entities["sun.sun"]?.state === "below_horizon";
}

export function WeatherFx(props: { condition: string | undefined; night?: boolean; look: FxLook }) {
  const layers = weatherScene(props.condition, props.night ?? false);
  if (layers.length === 0) return null;
  return (
    <div class={`wxfx wxfx--${props.look} wxfx--${weatherIcon(props.condition)}`} aria-hidden="true">
      {layers.map((l) => {
        switch (l) {
          case "sun":
            return (
              <i key={l} class="wxfx-sun">
                <i class="wxfx-rays" />
              </i>
            );
          case "moon":
            return <i key={l} class="wxfx-moon" />;
          case "clouds":
            return <Clouds key={l} look={props.look} count={2} seed={7} />;
          case "overcast":
            return <Clouds key={l} look={props.look} count={4} seed={11} />;
          case "flash":
            return (
              <i key={l} class="wxfx-flash">
                <svg class="wxfx-bolt" viewBox="0 0 20 26">
                  <path d={BOLT} />
                </svg>
              </i>
            );
          case "fog":
            return (
              <i key={l} class="wxfx-fogs">
                <i class="wxfx-fog" />
                <i class="wxfx-fog" />
                <i class="wxfx-fog" />
              </i>
            );
          default:
            return <Particles key={l} layer={l} seed={l.length * 31 + 5} />;
        }
      })}
    </div>
  );
}
