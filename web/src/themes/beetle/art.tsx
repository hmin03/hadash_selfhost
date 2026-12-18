import type { BeetleFact } from "./facts.js";

/**
 * Original cartoon beetles: side view facing left, thick outlines, glossy
 * shells, big shiny eyes and chunky legs. Each species gets its own horns
 * or jaws and colours from facts.ts.
 */

const INK = "#1c1716";
const OUT = { stroke: INK, "stroke-width": 3.5, "stroke-linejoin": "round", "stroke-linecap": "round" } as const;

type RGB = [number, number, number];
const toRgb = (hex: string): RGB => {
  const h = hex.slice(1);
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as RGB);
};
const lum = (hex: string) => {
  const [r, g, b] = toRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
/** Near-black parts become a soft charcoal so shading still reads. */
const cartoon = (hex: string) => (lum(hex) < 0.14 ? mix(hex, "#6a6670", 0.45) : hex);

/** A tapered horn or jaw: base from b1 to b2, curving through c1/c2 to the tip. */
function horn(b1: [number, number], b2: [number, number], c1: [number, number], c2: [number, number], tip: [number, number]) {
  return `M${b1[0]} ${b1[1]} Q${c1[0]} ${c1[1]} ${tip[0]} ${tip[1]} Q${c2[0]} ${c2[1]} ${b2[0]} ${b2[1]} Z`;
}

/** Chunky leg: an ink stroke with a coloured stroke inside, plus a foot. */
function Leg(props: { d: string; color: string; foot: [number, number] }) {
  return (
    <g>
      <path d={props.d} fill="none" stroke={INK} stroke-width="13" stroke-linecap="round" stroke-linejoin="round" />
      <path d={props.d} fill="none" stroke={props.color} stroke-width="7" stroke-linecap="round" stroke-linejoin="round" />
      <ellipse cx={props.foot[0]} cy={props.foot[1]} rx="8" ry="5" fill={props.color} {...OUT} />
    </g>
  );
}

function Eye(props: { x: number; y: number; r: number }) {
  const { x, y, r } = props;
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="#fff" {...OUT} stroke-width="3" />
      <circle cx={x - r * 0.18} cy={y + r * 0.08} r={r * 0.62} fill={INK} />
      <circle cx={x - r * 0.38} cy={y - r * 0.22} r={r * 0.24} fill="#fff" />
      <circle cx={x + r * 0.05} cy={y + r * 0.3} r={r * 0.11} fill="#fff" />
    </g>
  );
}

export function BeetleArt(props: { beetle: BeetleFact; class?: string }) {
  const b = props.beetle;
  const h = b.horn ?? 1;
  const shell = b.shell[0];
  const shellHi = mix(b.shell[1], "#fff", 0.25);
  const body = cartoon(b.thorax);
  const bodyHi = mix(body, "#fff", 0.35);
  const bodyDark = mix(body, INK, 0.35);
  const legColor = cartoon(mix(b.thorax, "#3a3436", 0.5));
  const legBack = mix(legColor, INK, 0.35);
  const belly = mix(shell, "#e8d8c0", 0.45);

  // Horns and jaws drawn behind the head, and in front of it.
  const behind: preact.JSX.Element[] = [];
  const front: preact.JSX.Element[] = [];
  const H = (d: string, fill = body) => <path d={d} fill={fill} {...OUT} />;

  switch (b.shape) {
    case "hercules":
      // Long horn from the thorax arching over the head, and a head horn curling up to meet it.
      front.push(H(horn([78, 40], [100, 36], [54, 4 - 14 * h], [64, 18 - 10 * h], [26 - 26 * (h - 1), 54])));
      front.push(<path d={`M${50 - 6 * h} ${24 - 4 * h} l-4 7 l7 -2 z`} fill={body} {...OUT} stroke-width="2.5" />);
      front.push(H(horn([32, 92], [38, 104], [10 - 6 * h, 104], [16 - 6 * h, 110], [8 - 14 * (h - 1), 74])));
      front.push(<ellipse cx={58} cy={18 - 8 * h} rx="9" ry="3.5" fill="#fff" opacity="0.35" transform={`rotate(-20 58 ${18 - 8 * h})`} />);
      break;
    case "rhino":
      front.push(H(horn([40, 70], [56, 66], [30, 40 - 12 * h], [46, 46 - 10 * h], [54, 22 - 22 * (h - 1)])));
      front.push(<ellipse cx="40" cy={48 - 6 * h} rx="3" ry="7" fill="#fff" opacity="0.35" />);
      break;
    case "forked": {
      const ty = 28 - 20 * (h - 1);
      front.push(H(horn([40, 70], [56, 66], [32, 46], [48, 50], [44, ty])));
      front.push(H(horn([38, ty + 8], [48, ty + 8], [32, ty - 2], [40, ty], [30, ty - 12])));
      front.push(H(horn([42, ty + 6], [50, ty + 10], [52, ty - 4], [56, ty + 2], [60, ty - 10])));
      front.push(H(horn([86, 40], [98, 38], [84, 24], [92, 26], [80, 18])));
      break;
    }
    case "atlas":
      behind.push(H(horn([84, 36], [104, 36], [62, 4], [80, 26], [36, 4]), bodyDark));
      front.push(H(horn([62, 50], [84, 40], [26, 38], [50, 52], [14, 22])));
      front.push(H(horn([42, 68], [54, 64], [36, 48], [46, 50], [46, 38])));
      break;
    case "stag": {
      // Big jaws reaching forward from the mouth, tips hooked inward.
      const reach = 26 * h;
      behind.push(H(horn([30, 92], [36, 102], [14 - reach / 2, 112], [18 - reach / 2, 116], [-reach, 98]), bodyDark));
      front.push(H(horn([26, 80], [30, 94], [8 - reach / 2, 60], [12 - reach / 2, 84], [-reach, 84])));
      front.push(<path d={`M${10 - reach / 2} ${74 - 2 * h} l2 9 l6 -6 z`} fill={body} {...OUT} stroke-width="2.5" />);
      break;
    }
    case "titan":
      behind.push(H(horn([32, 92], [38, 100], [18, 104], [22, 108], [12, 92]), bodyDark));
      front.push(H(horn([30, 84], [34, 94], [16, 78], [20, 90], [10, 86])));
      break;
    case "goliath":
      front.push(<path d="M46 66 L44 52 M44 52 L36 44 M44 52 L52 44" fill="none" stroke={INK} stroke-width="9" stroke-linecap="round" />);
      front.push(<path d="M46 66 L44 52 M44 52 L36 44 M44 52 L52 44" fill="none" stroke={bodyDark} stroke-width="4" stroke-linecap="round" />);
      break;
  }

  const top = b.shape === "hercules" ? Math.min(4 - 16 * h, 0) : b.shape === "forked" ? Math.min(4 - 20 * h, 0) : b.shape === "rhino" ? Math.min(12 - 24 * (h - 1) - 12, 0) : b.shape === "atlas" ? -4 : 0;
  const left = b.shape === "stag" ? -16 - 26 * h : b.shape === "hercules" ? Math.min(-14 * h, -10) : -10;
  return (
    <svg class={props.class} viewBox={`${left} ${top} ${226 - left} ${146 - top}`} role="img" aria-label={b.name}>
      {/* far-side legs */}
      <Leg d="M118 100 Q122 118 112 132" color={legBack} foot={[106, 134]} />
      <Leg d="M170 98 Q186 112 190 130" color={legBack} foot={[194, 134]} />
      {behind}
      {/* belly */}
      <path d="M88 96 Q96 122 150 122 Q196 120 206 92 Z" fill={belly} {...OUT} />
      <path d="M110 104 L112 118 M132 106 L132 121 M154 106 L154 121 M176 104 L174 117" stroke={INK} stroke-width="2.5" opacity="0.55" />
      {/* shell */}
      <path d="M84 92 C82 44 122 22 160 24 C200 26 216 60 208 88 C200 102 178 104 150 104 L104 104 C92 103 84 99 84 92 Z" fill={shell} {...OUT} />
      <path d="M112 30 C140 46 176 70 208 82" fill="none" stroke={INK} stroke-width="3" opacity="0.45" stroke-linecap="round" />
      <ellipse cx="150" cy="44" rx="34" ry="11" fill={shellHi} opacity="0.85" transform="rotate(10 150 44)" />
      <ellipse cx="124" cy="40" rx="8" ry="4.5" fill="#fff" opacity="0.65" transform="rotate(-15 124 40)" />
      <ellipse cx="186" cy="64" rx="6" ry="3" fill="#fff" opacity="0.4" transform="rotate(40 186 64)" />
      {/* thorax */}
      <path d="M60 72 C56 42 82 30 104 34 C124 40 126 68 116 86 C106 100 74 100 64 90 Z" fill={body} {...OUT} />
      {b.shape === "goliath" && (
        <path d="M78 36 L74 94 M92 34 L92 98 M106 38 L110 92" stroke={INK} stroke-width="6" stroke-linecap="round" />
      )}
      <ellipse cx="94" cy="46" rx="13" ry="6" fill={bodyHi} opacity="0.7" transform="rotate(-15 94 46)" />
      {/* near-side legs */}
      <Leg d="M78 94 Q66 112 70 130" color={legColor} foot={[66, 134]} />
      <Leg d="M120 102 Q136 116 136 132" color={legColor} foot={[140, 134]} />
      <Leg d="M166 102 Q176 118 168 134" color={legColor} foot={[172, 136]} />
      {/* head */}
      <circle cx="50" cy="84" r="25" fill={body} {...OUT} />
      <ellipse cx="44" cy="68" rx="8" ry="4" fill={bodyHi} opacity="0.6" transform="rotate(-20 44 68)" />
      {front}
      <Eye x={38} y={82} r={11} />
      <Eye x={62} y={84} r={12.5} />
      <path d="M34 99 Q42 104 50 100" fill="none" stroke={INK} stroke-width="3" stroke-linecap="round" />
    </svg>
  );
}

export type Stage = "egg" | "larva" | "pupa" | "adult";

export function stageFor(done: number, total: number): Stage {
  if (total === 0 || done === 0) return "egg";
  const r = done / total;
  if (r >= 1) return "adult";
  if (r >= 0.5) return "pupa";
  return "larva";
}

/** Life-cycle drawings for the task progress, in the same cartoon style. */
export function StageArt(props: { stage: Exclude<Stage, "adult">; class?: string }) {
  if (props.stage === "egg") {
    return (
      <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="egg">
        <ellipse cx="50" cy="56" rx="24" ry="30" fill="#f6eed8" {...OUT} />
        <ellipse cx="41" cy="42" rx="6" ry="9" fill="#fff" opacity="0.9" transform="rotate(20 41 42)" />
        <path d="M58 76 Q64 72 68 64" fill="none" stroke="#d8c9a4" stroke-width="4" stroke-linecap="round" />
      </svg>
    );
  }
  if (props.stage === "larva") {
    return (
      <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="grub">
        <path d="M74 40 Q82 74 52 84 Q20 90 18 60 Q18 44 32 42 Q36 64 52 64 Q66 62 60 40 Z" fill="#f3e6c4" {...OUT} />
        <path d="M28 52 L37 50 M30 64 L39 60 M38 74 L44 66 M50 78 L52 68 M62 76 L61 66 M70 66 L64 62" stroke={INK} stroke-width="2.5" opacity="0.4" stroke-linecap="round" />
        <circle cx="67" cy="38" r="12" fill="#d9853f" {...OUT} />
        <Eye x={63} y={36} r={4.5} />
        <Eye x={72} y={37} r={4.5} />
        <path d="M62 44 Q66 47 70 44" fill="none" stroke={INK} stroke-width="2" stroke-linecap="round" />
      </svg>
    );
  }
  return (
    <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="pupa">
      <path d="M50 12 Q70 18 68 48 Q66 80 50 90 Q34 80 32 48 Q30 18 50 12 Z" fill="#cf9f5e" {...OUT} />
      <path d="M38 42 Q50 46 62 42 M37 55 Q50 59 63 55 M39 67 Q50 71 61 67 M43 78 Q50 81 57 78" stroke={INK} stroke-width="2.5" opacity="0.4" fill="none" stroke-linecap="round" />
      <ellipse cx="42" cy="28" rx="4" ry="8" fill="#fff" opacity="0.5" transform="rotate(15 42 28)" />
      <path d="M40 30 Q44 33 48 30 M53 30 Q57 33 61 30" fill="none" stroke={INK} stroke-width="2.5" stroke-linecap="round" />
      <text x="66" y="20" font-family="Caveat, cursive" font-size="14" font-weight="700" fill={INK}>z</text>
      <text x="74" y="12" font-family="Caveat, cursive" font-size="10" font-weight="700" fill={INK}>z</text>
    </svg>
  );
}
