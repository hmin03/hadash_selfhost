import type { WeatherIcon } from "../../../../shared/weather.js";

/**
 * Original cartoon cat art for the cats theme: a mascot that dresses for the
 * weather, cat-eared weather icons, room-control icons, paws and fish. All
 * drawn as SVG so it stays crisp on any tablet.
 */

export const INK = "#4a3428";
const FUR = "#f7a964";
const FUR_DARK = "#e08a45";
const CREAM = "#fff0dc";
const PINK = "#ff9db5";
const BLUSH = "#ff8fab";

export type Mood = "normal" | "happy" | "sleepy";

function Eyes(props: { mood: Mood }) {
  if (props.mood === "happy") {
    return (
      <g fill="none" stroke={INK} stroke-width="3.2" stroke-linecap="round">
        <path d="M40 54 Q46 46 52 54" />
        <path d="M68 54 Q74 46 80 54" />
      </g>
    );
  }
  if (props.mood === "sleepy") {
    return (
      <g fill="none" stroke={INK} stroke-width="3.2" stroke-linecap="round">
        <path d="M40 52 Q46 58 52 52" />
        <path d="M68 52 Q74 58 80 52" />
      </g>
    );
  }
  return (
    <g class="cat-eyes">
      <ellipse cx="46" cy="52" rx="5.5" ry="7" fill={INK} />
      <ellipse cx="74" cy="52" rx="5.5" ry="7" fill={INK} />
      <circle cx="48" cy="49" r="2.2" fill="#fff" />
      <circle cx="76" cy="49" r="2.2" fill="#fff" />
      <circle cx="44.5" cy="55.5" r="1" fill="#fff" />
      <circle cx="72.5" cy="55.5" r="1" fill="#fff" />
    </g>
  );
}

/** The mascot: a round orange kitten. Its outfit follows the weather. */
export function Mascot(props: { weather?: WeatherIcon; mood?: Mood; class?: string; size?: string }) {
  const w = props.weather;
  const mood: Mood = props.mood ?? (w === "moon" ? "sleepy" : "normal");
  const rainy = w === "rain" || w === "storm";
  return (
    <svg class={`cat-mascot ${props.class ?? ""}`} viewBox="0 -26 124 152" width={props.size} height={props.size} role="img" aria-label="cartoon cat">
      {/* tail, behind the body */}
      <g class="cat-tail">
        <path d="M86 108 Q112 104 110 80 Q108 66 98 70" fill="none" stroke={INK} stroke-width="13" stroke-linecap="round" />
        <path d="M86 108 Q112 104 110 80 Q108 66 98 70" fill="none" stroke={FUR} stroke-width="8" stroke-linecap="round" />
        <path d="M108 86 L113 85 M106 96 L111 97" stroke={FUR_DARK} stroke-width="3" stroke-linecap="round" />
      </g>
      {/* body */}
      <ellipse cx="60" cy="96" rx="31" ry="25" fill={FUR} stroke={INK} stroke-width="3" />
      <ellipse cx="60" cy="100" rx="17" ry="16" fill={CREAM} />
      <ellipse cx="48" cy="118" rx="9" ry="6" fill={CREAM} stroke={INK} stroke-width="2.6" />
      <ellipse cx="72" cy="118" rx="9" ry="6" fill={CREAM} stroke={INK} stroke-width="2.6" />
      {w === "snow" && (
        <g>
          <path d="M33 77 Q60 90 87 77 L87 85 Q60 98 33 85 Z" fill="#ff5a6e" stroke={INK} stroke-width="2.6" stroke-linejoin="round" />
          <path d="M72 86 L76 106 L84 104 L80 84 Z" fill="#ff5a6e" stroke={INK} stroke-width="2.6" stroke-linejoin="round" />
          <path d="M44 84 L46 80 M56 87 L57 83 M68 86 L68 82" stroke="#fff" stroke-width="2.4" stroke-linecap="round" />
        </g>
      )}
      {/* head */}
      <g class="cat-head">
        <path d="M28 44 L30 10 L54 28 Z" fill={FUR} stroke={INK} stroke-width="3" stroke-linejoin="round" />
        <path d="M92 44 L90 10 L66 28 Z" fill={FUR} stroke={INK} stroke-width="3" stroke-linejoin="round" />
        <path d="M33 34 L34 18 L46 28 Z" fill={PINK} />
        <path d="M87 34 L86 18 L74 28 Z" fill={PINK} />
        <ellipse cx="60" cy="54" rx="36" ry="30" fill={FUR} stroke={INK} stroke-width="3" />
        <path d="M52 27 L53 35 M60 25 L60 34 M68 27 L67 35" stroke={FUR_DARK} stroke-width="3.2" stroke-linecap="round" />
        <ellipse cx="60" cy="68" rx="16" ry="11" fill={CREAM} />
        <ellipse cx="36" cy="63" rx="6" ry="3.6" fill={BLUSH} opacity="0.7" />
        <ellipse cx="84" cy="63" rx="6" ry="3.6" fill={BLUSH} opacity="0.7" />
        <Eyes mood={mood} />
        {w === "sun" && (
          <g>
            <rect x="35" y="44" width="21" height="15" rx="6" fill={INK} />
            <rect x="64" y="44" width="21" height="15" rx="6" fill={INK} />
            <path d="M56 49 Q60 46 64 49" fill="none" stroke={INK} stroke-width="3" />
            <path d="M39 48 L45 48" stroke="#9fd8ff" stroke-width="2.4" stroke-linecap="round" />
            <path d="M68 48 L74 48" stroke="#9fd8ff" stroke-width="2.4" stroke-linecap="round" />
          </g>
        )}
        <path d="M56 61 L64 61 L60 66 Z" fill={PINK} stroke={INK} stroke-width="2" stroke-linejoin="round" />
        <path d="M53 69 Q56.5 73 60 69 Q63.5 73 67 69" fill="none" stroke={INK} stroke-width="2.4" stroke-linecap="round" />
        <g stroke={INK} stroke-width="2" stroke-linecap="round">
          <path d="M24 60 L40 63" />
          <path d="M24 70 L40 67" />
          <path d="M96 60 L80 63" />
          <path d="M96 70 L80 67" />
        </g>
      </g>
      {rainy && (
        <g class="cat-umbrella">
          <path d="M60 -2 L60 -22" stroke={INK} stroke-width="3" stroke-linecap="round" />
          <path d="M6 18 Q60 -40 114 18 Q105 10 96 18 Q87 10 78 18 Q69 10 60 18 Q51 10 42 18 Q33 10 24 18 Q15 10 6 18 Z" fill="#7cc6ff" stroke={INK} stroke-width="3" stroke-linejoin="round" />
          <path d="M60 18 Q50 -12 60 -21 Q70 -12 60 18" fill="#b9e2ff" stroke={INK} stroke-width="2" />
        </g>
      )}
      {w === "moon" && (
        <g class="cat-zzz" fill={INK} font-family="Fredoka, sans-serif" font-weight="600">
          <text x="94" y="20" font-size="14">z</text>
          <text x="104" y="6" font-size="18">z</text>
        </g>
      )}
    </svg>
  );
}

/** A cat head peeking over an edge, paws first. */
export function PeekCat(props: { class?: string }) {
  return (
    <svg class={props.class} viewBox="0 0 100 56" role="presentation">
      <path d="M18 40 L22 6 L42 22 Z" fill="#9aa3b5" stroke={INK} stroke-width="3" stroke-linejoin="round" />
      <path d="M82 40 L78 6 L58 22 Z" fill="#9aa3b5" stroke={INK} stroke-width="3" stroke-linejoin="round" />
      <path d="M24 28 L25 14 L35 22 Z" fill={PINK} />
      <path d="M76 28 L75 14 L65 22 Z" fill={PINK} />
      <path d="M14 56 Q14 18 50 18 Q86 18 86 56 Z" fill="#9aa3b5" stroke={INK} stroke-width="3" />
      <path d="M42 22 L43 30 M50 20 L50 29 M58 22 L57 30" stroke="#7b8497" stroke-width="3" stroke-linecap="round" />
      <g class="cat-eyes">
        <ellipse cx="38" cy="40" rx="4.5" ry="6" fill={INK} />
        <ellipse cx="62" cy="40" rx="4.5" ry="6" fill={INK} />
        <circle cx="39.5" cy="37.5" r="1.8" fill="#fff" />
        <circle cx="63.5" cy="37.5" r="1.8" fill="#fff" />
      </g>
      <path d="M47 48 L53 48 L50 51 Z" fill={PINK} />
      <ellipse cx="28" cy="54" rx="10" ry="6" fill="#c9cfdb" stroke={INK} stroke-width="2.6" />
      <ellipse cx="72" cy="54" rx="10" ry="6" fill="#c9cfdb" stroke={INK} stroke-width="2.6" />
    </svg>
  );
}

/** A side-view kitten that walks along the bottom of the screen now and then. */
export function WalkingCat() {
  return (
    <svg viewBox="0 0 90 60" role="presentation">
      <path class="walk-tail" d="M18 30 Q4 26 6 10" fill="none" stroke={INK} stroke-width="8" stroke-linecap="round" />
      <path class="walk-tail" d="M18 30 Q4 26 6 10" fill="none" stroke="#3d3d48" stroke-width="4.4" stroke-linecap="round" />
      <rect class="walk-leg walk-leg--a" x="22" y="38" width="7" height="16" rx="3.5" fill="#3d3d48" stroke={INK} stroke-width="2" />
      <rect class="walk-leg walk-leg--b" x="34" y="38" width="7" height="16" rx="3.5" fill="#3d3d48" stroke={INK} stroke-width="2" />
      <rect class="walk-leg walk-leg--b" x="50" y="38" width="7" height="16" rx="3.5" fill="#3d3d48" stroke={INK} stroke-width="2" />
      <rect class="walk-leg walk-leg--a" x="60" y="38" width="7" height="16" rx="3.5" fill="#3d3d48" stroke={INK} stroke-width="2" />
      <ellipse cx="44" cy="36" rx="28" ry="13" fill="#3d3d48" stroke={INK} stroke-width="2.4" />
      <path d="M62 18 L64 4 L72 14 Z M80 18 L80 4 L72 12 Z" fill="#3d3d48" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      <circle cx="72" cy="24" r="13" fill="#3d3d48" stroke={INK} stroke-width="2.4" />
      <circle cx="77" cy="22" r="2.4" fill="#ffe27a" />
      <path d="M84 27 L83 28" stroke={PINK} stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}

export function Paw(props: { size?: string; color?: string; class?: string }) {
  const c = props.color ?? INK;
  return (
    <svg class={props.class} viewBox="0 0 32 32" width={props.size} height={props.size} role="presentation">
      <ellipse cx="16" cy="21" rx="8" ry="6.5" fill={c} />
      <ellipse cx="6.5" cy="13" rx="3" ry="3.8" fill={c} />
      <ellipse cx="12.5" cy="7.5" rx="3" ry="3.8" fill={c} />
      <ellipse cx="19.5" cy="7.5" rx="3" ry="3.8" fill={c} />
      <ellipse cx="25.5" cy="13" rx="3" ry="3.8" fill={c} />
    </svg>
  );
}

export function Fish(props: { size?: string; class?: string }) {
  return (
    <svg class={props.class} viewBox="0 0 40 24" width={props.size} height={props.size} role="presentation">
      <path d="M4 12 Q16 0 28 8 L36 3 L35 12 L36 21 L28 16 Q16 24 4 12 Z" fill="#7cc6ff" stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
      <circle cx="11" cy="11" r="1.8" fill={INK} />
      <path d="M17 8 Q20 12 17 16" fill="none" stroke={INK} stroke-width="1.8" />
    </svg>
  );
}

export function Heart(props: { size?: string; class?: string; color?: string }) {
  return (
    <svg class={props.class} viewBox="0 0 32 30" width={props.size} height={props.size} role="presentation">
      <path d="M16 28 C4 19 2 12 4 8 C6 3 13 2 16 8 C19 2 26 3 28 8 C30 12 28 19 16 28 Z" fill={props.color ?? "#ff6f91"} stroke={INK} stroke-width="2.4" stroke-linejoin="round" />
    </svg>
  );
}

/* ---------- Weather icons: clouds with cat ears, a sun with a face ---------- */

function Cloud(props: { y?: number; fill?: string }) {
  const y = props.y ?? 0;
  const fill = props.fill ?? "#fff";
  return (
    <g transform={`translate(0 ${y})`}>
      <path d="M20 24 L21 13 L29 20 Z M44 21 L46 11 L38 17 Z" fill={fill} stroke={INK} stroke-width="2.6" stroke-linejoin="round" />
      <path d="M15 46 Q5 46 6 37 Q7 29 16 29 Q18 17 31 17 Q43 17 46 27 Q57 27 58 37 Q58 46 49 46 Z" fill={fill} stroke={INK} stroke-width="2.8" stroke-linejoin="round" />
      <circle cx="26" cy="34" r="1.8" fill={INK} />
      <circle cx="38" cy="34" r="1.8" fill={INK} />
      <path d="M29 38 Q32 41 35 38" fill="none" stroke={INK} stroke-width="1.8" stroke-linecap="round" />
    </g>
  );
}

function Sun(props: { cx: number; cy: number; r: number; face?: boolean }) {
  const { cx, cy, r } = props;
  const rays = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2;
    return (
      <path
        key={i}
        d={`M${cx + Math.cos(a) * (r + 4)} ${cy + Math.sin(a) * (r + 4)} L${cx + Math.cos(a) * (r + 10)} ${cy + Math.sin(a) * (r + 10)}`}
        stroke="#ffb627"
        stroke-width="3.6"
        stroke-linecap="round"
      />
    );
  });
  return (
    <g>
      <g class="icon-rays">{rays}</g>
      <circle cx={cx} cy={cy} r={r} fill="#ffd54a" stroke={INK} stroke-width="2.8" />
      {props.face !== false && (
        <g>
          <circle cx={cx - r * 0.35} cy={cy - r * 0.08} r="1.9" fill={INK} />
          <circle cx={cx + r * 0.35} cy={cy - r * 0.08} r="1.9" fill={INK} />
          <path d={`M${cx - 3.5} ${cy + r * 0.3} Q${cx} ${cy + r * 0.3 + 4} ${cx + 3.5} ${cy + r * 0.3}`} fill="none" stroke={INK} stroke-width="1.9" stroke-linecap="round" />
          <ellipse cx={cx - r * 0.6} cy={cy + r * 0.3} rx="2.6" ry="1.6" fill={BLUSH} opacity="0.8" />
          <ellipse cx={cx + r * 0.6} cy={cy + r * 0.3} rx="2.6" ry="1.6" fill={BLUSH} opacity="0.8" />
        </g>
      )}
    </g>
  );
}

const DROP = "M0 0 Q-4 6 0 8 Q4 6 0 0 Z";

function iconBody(icon: WeatherIcon) {
  switch (icon) {
    case "sun":
      return <Sun cx={32} cy={32} r={15} />;
    case "moon":
      return (
        <g>
          <path d="M38 8 A24 24 0 1 0 56 42 A19 19 0 1 1 38 8 Z" fill="#ffe27a" stroke={INK} stroke-width="2.8" stroke-linejoin="round" />
          <path d="M22 34 Q25 37 28 34 M33 40 Q36 43 39 40" fill="none" stroke={INK} stroke-width="1.9" stroke-linecap="round" />
          <path d="M50 14 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5 -3.5 -3.5 -1.5 3.5 -1.5 Z" fill="#ffe27a" stroke={INK} stroke-width="1.4" />
        </g>
      );
    case "partly":
      return (
        <g>
          <g transform="translate(14 -8) scale(0.75)">
            <Sun cx={32} cy={32} r={14} face={false} />
          </g>
          <Cloud y={6} />
        </g>
      );
    case "cloud":
      return <Cloud y={2} />;
    case "rain":
      return (
        <g>
          <Cloud y={-6} fill="#eaf2ff" />
          <g fill="#4fa8ff" stroke={INK} stroke-width="1.4">
            <path transform="translate(20 46)" d={DROP} />
            <path transform="translate(32 50)" d={DROP} />
            <path transform="translate(44 46)" d={DROP} />
          </g>
        </g>
      );
    case "storm":
      return (
        <g>
          <Cloud y={-6} fill="#c7ccd8" />
          <path d="M33 38 L25 50 L32 50 L28 62 L41 46 L34 46 L38 38 Z" fill="#ffd54a" stroke={INK} stroke-width="2.2" stroke-linejoin="round" />
        </g>
      );
    case "snow":
      return (
        <g>
          <Cloud y={-6} fill="#f2f7ff" />
          <g stroke="#7cc6ff" stroke-width="2.6" stroke-linecap="round">
            {[20, 32, 44].map((x, i) => (
              <g key={x} transform={`translate(${x} ${i === 1 ? 53 : 48})`}>
                <path d="M-4 0 L4 0 M-2 -3.5 L2 3.5 M-2 3.5 L2 -3.5" />
              </g>
            ))}
          </g>
        </g>
      );
    case "fog":
      return (
        <g stroke="#9aa3b5" stroke-width="4.5" stroke-linecap="round">
          <path d="M10 22 L46 22" />
          <path d="M18 33 L56 33" />
          <path d="M8 44 L42 44" />
        </g>
      );
    case "wind":
      return (
        <g fill="none" stroke="#7cc6ff" stroke-width="4" stroke-linecap="round">
          <path d="M6 22 L40 22 Q50 22 50 14 Q50 7 43 8" />
          <path d="M6 34 L52 34 Q60 34 60 42 Q60 49 53 48" />
          <path d="M10 46 L32 46" />
        </g>
      );
  }
}

export function WeatherIconArt(props: { icon: WeatherIcon; size: string; class?: string }) {
  return (
    <svg class={props.class} viewBox="0 0 64 64" width={props.size} height={props.size} role="img" aria-label={props.icon}>
      {iconBody(props.icon)}
    </svg>
  );
}

/* ---------- Room-control icons ---------- */

const DOMAIN_ICON: Record<string, string> = {
  light: "light",
  switch: "switch",
  input_boolean: "switch",
  automation: "switch",
  fan: "fan",
  climate: "climate",
  cover: "cover",
  scene: "scene",
  script: "scene",
  button: "scene",
  input_button: "scene",
  lock: "lock",
  media_player: "media",
  vacuum: "vacuum",
};

function controlBody(kind: string, c: { a: string; b: string }) {
  const s = { stroke: INK, "stroke-width": 2.2, "stroke-linejoin": "round" as const, "stroke-linecap": "round" as const };
  switch (kind) {
    case "light":
      return (
        <g {...s}>
          <path d="M16 4 Q25 4 25 13 Q25 18 20 21 L20 24 L12 24 L12 21 Q7 18 7 13 Q7 4 16 4 Z" fill={c.a} />
          <rect x="12" y="24" width="8" height="4.5" rx="1.5" fill={c.b} />
          <path d="M13 14 Q16 17 19 14" fill="none" />
        </g>
      );
    case "switch":
      return (
        <g {...s}>
          <rect x="3" y="10" width="26" height="13" rx="6.5" fill={c.a} />
          <circle cx="22.5" cy="16.5" r="4.5" fill="#fff" />
        </g>
      );
    case "fan":
      return (
        <g {...s} fill={c.a}>
          <path d="M16 16 Q8 4 16 4 Q22 6 16 16 Z" />
          <path d="M16 16 Q29 14 26 21 Q22 26 16 16 Z" />
          <path d="M16 16 Q9 28 5 21 Q4 16 16 16 Z" />
          <circle cx="16" cy="16" r="3" fill={c.b} />
        </g>
      );
    case "climate":
      return (
        <g {...s}>
          <path d="M13 20 L13 6 Q13 3 16 3 Q19 3 19 6 L19 20 Q23 22 23 25 Q23 30 16 30 Q9 30 9 25 Q9 22 13 20 Z" fill="#fff" />
          <circle cx="16" cy="25" r="3.6" fill={c.a} stroke="none" />
          <path d="M16 23 L16 11" stroke={c.a} stroke-width="3" />
        </g>
      );
    case "cover":
      return (
        <g {...s}>
          <rect x="4" y="4" width="24" height="24" rx="4" fill="#fff" />
          <path d="M4 10 L28 10 M4 15 L28 15 M4 20 L28 20" />
          <rect x="4" y="4" width="24" height="16" rx="4" fill={c.a} opacity="0.6" stroke="none" />
        </g>
      );
    case "scene":
      return (
        <g {...s}>
          <path d="M16 3 L19.6 11.4 L28.6 12 L21.6 17.8 L23.8 26.6 L16 21.8 L8.2 26.6 L10.4 17.8 L3.4 12 L12.4 11.4 Z" fill={c.a} />
        </g>
      );
    case "lock":
      return (
        <g {...s}>
          <path d="M10 14 L10 10 Q10 4 16 4 Q22 4 22 10 L22 14" fill="none" />
          <rect x="6" y="14" width="20" height="15" rx="4" fill={c.a} />
          <circle cx="16" cy="21" r="2.2" fill={INK} />
        </g>
      );
    case "media":
      return (
        <g {...s} fill={c.a}>
          <path d="M12 23 L12 7 L26 4 L26 20" fill="none" />
          <ellipse cx="9" cy="24" rx="4.5" ry="3.6" />
          <ellipse cx="23" cy="21" rx="4.5" ry="3.6" />
        </g>
      );
    case "vacuum":
      return (
        <g {...s}>
          <path d="M8 12 L8 5 L13 9 M24 12 L24 5 L19 9" fill={c.a} />
          <circle cx="16" cy="18" r="11" fill={c.a} />
          <circle cx="12" cy="17" r="1.6" fill={INK} stroke="none" />
          <circle cx="20" cy="17" r="1.6" fill={INK} stroke="none" />
          <path d="M14 22 Q16 24 18 22" fill="none" />
        </g>
      );
    default:
      return (
        <g {...s}>
          <circle cx="16" cy="17" r="12" fill="#fff" />
          <path d="M16 17 L22 11" />
          <circle cx="16" cy="17" r="2.4" fill={c.a} />
        </g>
      );
  }
}

const CONTROL_COLORS: Record<string, string> = {
  light: "#ffd54a",
  switch: "#7fdca4",
  fan: "#7cc6ff",
  climate: "#ff7a7a",
  cover: "#b39bff",
  scene: "#ffb627",
  lock: "#ffcf6b",
  media: "#ff9db5",
  vacuum: "#9aa3b5",
  sensor: "#7cc6ff",
};

export function ControlIcon(props: { domain: string; dim?: boolean; size: string }) {
  const kind = DOMAIN_ICON[props.domain] ?? "sensor";
  const a = props.dim ? "#e4ddd3" : CONTROL_COLORS[kind]!;
  const b = props.dim ? "#cfc6ba" : "#c9cfdb";
  return (
    <svg viewBox="0 0 32 32" width={props.size} height={props.size} role="presentation">
      {controlBody(kind, { a, b })}
    </svg>
  );
}
