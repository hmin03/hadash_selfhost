import type { BeetleFact } from "./facts.js";

/**
 * Original top-down beetle illustrations, built from a few shapes so each
 * species gets its own horns, jaws and colours.
 */
export function BeetleArt(props: { beetle: BeetleFact; class?: string }) {
  const b = props.beetle;
  const h = b.horn ?? 1;
  const id = b.latin.replace(/\W/g, "");
  const ink = "#2b2118";

  const legs = (
    <g stroke={ink} stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M38 62 L24 56 L16 44" />
      <path d="M62 62 L76 56 L84 44" />
      <path d="M36 78 L20 80 L12 92" />
      <path d="M64 78 L80 80 L88 92" />
      <path d="M38 94 L26 106 L22 120" />
      <path d="M62 94 L74 106 L78 120" />
    </g>
  );

  let front = null;
  switch (b.shape) {
    case "hercules":
      front = (
        <g fill={b.thorax} stroke={ink} stroke-width="1.5">
          <path d={`M46 46 Q44 ${30 - 14 * h} 50 ${16 - 22 * h} Q56 ${30 - 14 * h} 54 46 Z`} />
          <path d={`M47 38 Q42 ${28 - 6 * h} 44 ${22 - 10 * h} M53 38 Q58 ${28 - 6 * h} 56 ${22 - 10 * h}`} fill="none" stroke-width="2" />
        </g>
      );
      break;
    case "rhino":
      front = (
        <g fill={b.thorax} stroke={ink} stroke-width="1.5">
          <path d={`M46 40 Q47 ${26 - 10 * h} 50 ${18 - 16 * h} Q53 ${26 - 10 * h} 54 40 Z`} />
        </g>
      );
      break;
    case "forked":
      front = (
        <g fill="none" stroke={b.thorax} stroke-width="4" stroke-linecap="round">
          <path d={`M50 40 L50 ${20 - 8 * h}`} />
          <path d={`M50 ${20 - 8 * h} L43 ${12 - 10 * h} M50 ${20 - 8 * h} L57 ${12 - 10 * h}`} />
          <path d={`M43 ${12 - 10 * h} L40 ${8 - 12 * h} M43 ${12 - 10 * h} L46 ${6 - 12 * h} M57 ${12 - 10 * h} L54 ${6 - 12 * h} M57 ${12 - 10 * h} L60 ${8 - 12 * h}`} stroke-width="3" />
        </g>
      );
      break;
    case "atlas":
      front = (
        <g fill={b.thorax} stroke={ink} stroke-width="1.5">
          <path d="M47 40 Q48 24 50 14 Q52 24 53 40 Z" />
          <path d="M36 48 Q26 34 24 18 Q32 30 42 44 Z" />
          <path d="M64 48 Q74 34 76 18 Q68 30 58 44 Z" />
        </g>
      );
      break;
    case "stag":
      front = (
        <g fill={b.thorax} stroke={ink} stroke-width="1.5">
          <path d={`M45 40 Q30 ${30 - 6 * h} 34 ${14 - 16 * h} Q40 ${18 - 12 * h} 38 ${26 - 8 * h} Q44 ${32 - 4 * h} 48 40 Z`} />
          <path d={`M55 40 Q70 ${30 - 6 * h} 66 ${14 - 16 * h} Q60 ${18 - 12 * h} 62 ${26 - 8 * h} Q56 ${32 - 4 * h} 52 40 Z`} />
        </g>
      );
      break;
    case "titan":
      front = (
        <g fill={b.thorax} stroke={ink} stroke-width="1.5">
          <path d="M44 40 Q36 34 40 26 Q44 30 48 38 Z" />
          <path d="M56 40 Q64 34 60 26 Q56 30 52 38 Z" />
        </g>
      );
      break;
    case "goliath":
      front = (
        <g fill="none" stroke={ink} stroke-width="3" stroke-linecap="round">
          <path d="M50 40 L50 32 M50 32 L45 26 M50 32 L55 26" />
        </g>
      );
      break;
  }

  const top = Math.min(4 - 22 * h, -10);
  return (
    <svg class={props.class} viewBox={`0 ${top} 100 ${150 - top}`} role="img" aria-label={b.name}>
      <defs>
        <linearGradient id={`shell-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color={b.shell[1]} />
          <stop offset="0.55" stop-color={b.shell[0]} />
          <stop offset="1" stop-color={b.shell[0]} />
        </linearGradient>
      </defs>
      {legs}
      {/* antennae */}
      <g stroke={ink} stroke-width="1.6" fill="none" stroke-linecap="round">
        <path d="M45 40 Q38 34 34 36" />
        <path d="M55 40 Q62 34 66 36" />
      </g>
      {/* head */}
      <ellipse cx="50" cy="42" rx="8" ry="6" fill={b.thorax} stroke={ink} stroke-width="1.5" />
      {front}
      {/* pronotum */}
      <path d="M34 48 Q50 40 66 48 Q70 58 64 66 Q50 70 36 66 Q30 58 34 48 Z" fill={b.shape === "goliath" ? b.thorax : b.thorax} stroke={ink} stroke-width="1.5" />
      {b.shape === "goliath" && (
        <g stroke={ink} stroke-width="2.2" stroke-linecap="round">
          <path d="M42 50 L40 62 M50 47 L50 64 M58 50 L60 62" />
        </g>
      )}
      {/* elytra */}
      <path d="M36 68 Q50 64 64 68 Q72 96 62 124 Q50 132 38 124 Q28 96 36 68 Z" fill={`url(#shell-${id})`} stroke={ink} stroke-width="1.5" />
      <path d="M50 66 L50 129" stroke={ink} stroke-width="1.4" />
      {b.shape === "goliath" && (
        <g fill="#e9e2cf" opacity="0.85">
          <ellipse cx="42" cy="76" rx="3" ry="2" />
          <ellipse cx="58" cy="76" rx="3" ry="2" />
          <ellipse cx="40" cy="100" rx="2.5" ry="4" />
          <ellipse cx="60" cy="100" rx="2.5" ry="4" />
        </g>
      )}
      {/* shine */}
      <path d="M41 74 Q38 92 41 110" stroke="#fff" stroke-opacity="0.35" stroke-width="3" fill="none" stroke-linecap="round" />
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

/** Life-cycle drawings for the task progress. */
export function StageArt(props: { stage: Exclude<Stage, "adult">; class?: string }) {
  const ink = "#2b2118";
  if (props.stage === "egg") {
    return (
      <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="egg">
        <ellipse cx="50" cy="58" rx="20" ry="26" fill="#f4ecd6" stroke={ink} stroke-width="2" />
        <path d="M40 50 Q42 42 48 40" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" />
      </svg>
    );
  }
  if (props.stage === "larva") {
    return (
      <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="grub">
        <path d="M72 38 Q78 70 52 80 Q24 86 22 60 Q22 46 34 44 Q36 64 52 64 Q64 62 60 40 Z" fill="#f1e4c0" stroke={ink} stroke-width="2" />
        <g stroke={ink} stroke-width="1.4" opacity="0.6">
          <path d="M30 52 L38 50 M33 62 L41 58 M40 70 L46 64 M50 74 L53 66 M60 72 L60 64 M68 64 L63 60 M71 54 L64 52" />
        </g>
        <circle cx="66" cy="38" r="8" fill="#c9783a" stroke={ink} stroke-width="2" />
      </svg>
    );
  }
  return (
    <svg class={props.class} viewBox="0 0 100 100" role="img" aria-label="pupa">
      <path d="M50 14 Q68 20 66 48 Q64 78 50 88 Q36 78 34 48 Q32 20 50 14 Z" fill="#c99a5b" stroke={ink} stroke-width="2" />
      <path d="M50 14 Q52 6 50 2" stroke={ink} stroke-width="2.5" fill="none" />
      <g stroke={ink} stroke-width="1.4" opacity="0.55" fill="none">
        <path d="M38 40 Q50 44 62 40 M37 52 Q50 56 63 52 M38 64 Q50 68 62 64 M42 75 Q50 78 58 75" />
      </g>
    </svg>
  );
}
