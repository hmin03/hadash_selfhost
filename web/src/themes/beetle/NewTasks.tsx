import type { Task } from "../../display/data.js";
import { NewTasksOverlay } from "../../display/NewTasks.js";
import { BeetleArt } from "./art.js";
import type { BeetleFact } from "./facts.js";
import "./new-tasks.css";

/** The beetle of the day on the wing, with two strings down to the card it carries. */
function FlyingBeetle({ beetle }: { beetle: BeetleFact }) {
  const wing = "M0 0 C30 -34 84 -40 98 -16 C104 8 62 30 0 10 Z";
  return (
    <div class="bnt-flyer">
      <svg class="bnt-strings" viewBox="0 0 240 200" preserveAspectRatio="none" role="presentation">
        <path d="M108 120 Q80 165 40 204 M132 120 Q160 165 200 204" fill="none" />
      </svg>
      <div class="bnt-hover">
        <svg class="bnt-wings" viewBox="0 0 240 200" role="presentation">
          <g transform="translate(126 104)">
            <path class="bnt-wing" d={wing} />
          </g>
          <g transform="translate(114 104) scale(-1 1)">
            <path class="bnt-wing" d={wing} />
          </g>
        </svg>
        <BeetleArt beetle={beetle} class="bt-beetle-art bnt-beetle" />
      </div>
    </div>
  );
}

/** Leaves shaken loose by the landing. */
function Leaves() {
  return (
    <>
      {Array.from({ length: 10 }, (_, i) => (
        <svg
          key={i}
          class="bnt-leaf"
          viewBox="0 0 40 40"
          role="presentation"
          style={{ left: `${(i * 37 + 4) % 97}%`, "--n": i, "--dx": `${i % 2 ? 9 : -9}vw` } as Record<string, string | number>}
        >
          <path d="M6 34 Q2 8 34 6 Q36 36 6 34 Z" fill={i % 3 ? "var(--leaf)" : "var(--sun)"} stroke="var(--line)" stroke-width="2.5" stroke-linejoin="round" />
          <path d="M6 34 Q18 24 26 14" fill="none" stroke="var(--line)" stroke-width="2" stroke-linecap="round" />
        </svg>
      ))}
    </>
  );
}

export function BeetleNewTasks(props: { beetle: BeetleFact; tasks: Task[]; onConfirm: () => void; alerts?: preact.ComponentChildren }) {
  const { beetle, ...rest } = props;
  const n = props.tasks.length;
  return (
    <NewTasksOverlay
      {...rest}
      title="Beetle mail!"
      subtitle={`The ${beetle.name} flew in with ${n === 1 ? "a new task" : `${n} new tasks`}.`}
      confirmLabel="Got it, explorer!"
      art={<FlyingBeetle beetle={beetle} />}
      backdrop={<Leaves />}
      bullet={<span class="bnt-new">New</span>}
    />
  );
}
