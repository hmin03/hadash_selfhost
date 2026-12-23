import type { Task } from "../../display/data.js";
import { NewTasksOverlay } from "../../display/NewTasks.js";
import { Fish, Heart, INK, Mascot, Paw } from "./art.js";
import "./new-tasks.css";

const BOX = "#e0ad74";
const BOX_DARK = "#c98f55";

/** A cardboard box lands, rattles, and the kitten pops out in a fountain of treats. */
function DeliveryBox() {
  return (
    <div class="cnt-box">
      <svg class="cnt-back" viewBox="0 0 240 200" role="presentation">
        <path d="M48 108 L192 108 L192 130 L48 130 Z" fill="#8a5a30" stroke={INK} stroke-width="4" stroke-linejoin="round" />
        <path d="M48 108 L18 84 L40 76 L66 106 Z M192 108 L222 84 L200 76 L174 106 Z" fill={BOX} stroke={INK} stroke-width="4" stroke-linejoin="round" />
      </svg>
      <div class="cnt-treats">
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} style={{ "--dx": `${(i - 4) * 2.1}rem`, "--n": i } as Record<string, string | number>}>
            {i % 3 === 0 ? <Fish size="2.2rem" /> : i % 3 === 1 ? <Heart size="1.8rem" /> : <Paw size="1.7rem" color="#b39bff" />}
          </span>
        ))}
      </div>
      <div class="cnt-cat">
        <Mascot mood="happy" size="100%" />
      </div>
      <svg class="cnt-front" viewBox="0 0 240 200" role="presentation">
        <path d="M48 120 L192 120 L186 194 L54 194 Z" fill={BOX} stroke={INK} stroke-width="4" stroke-linejoin="round" />
        <path d="M108 120 L132 120 L131 150 L109 150 Z" fill={BOX_DARK} opacity="0.7" />
        <g transform="translate(145 152) scale(1.05)">
          <Paw size="32" color={INK} />
        </g>
        <g class="cnt-paws">
          <ellipse cx="88" cy="121" rx="13" ry="9" fill="#fff0dc" stroke={INK} stroke-width="3" />
          <ellipse cx="152" cy="121" rx="13" ry="9" fill="#fff0dc" stroke={INK} stroke-width="3" />
        </g>
      </svg>
      <svg class="cnt-lid" viewBox="0 0 240 200" role="presentation">
        <path d="M40 98 L200 98 L200 124 L40 124 Z" fill={BOX} stroke={INK} stroke-width="4" stroke-linejoin="round" />
        <path d="M108 98 L132 98 L132 124 L108 124 Z" fill={BOX_DARK} opacity="0.7" />
      </svg>
    </div>
  );
}

export function CatsNewTasks(props: { tasks: Task[]; onConfirm: () => void; alerts?: preact.ComponentChildren }) {
  const n = props.tasks.length;
  return (
    <NewTasksOverlay
      {...props}
      title="Special delivery!"
      subtitle={n === 1 ? "Meow! A new task just arrived." : `Meow! ${n} new tasks just arrived.`}
      confirmLabel="Got it, meow!"
      art={<DeliveryBox />}
      bullet={<Paw size="1.5rem" color="#ff9db5" class="cats-wiggle" />}
    />
  );
}
