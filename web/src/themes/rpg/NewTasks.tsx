import type { Task } from "../../display/data.js";
import { NewTasksOverlay } from "../../display/NewTasks.js";
import { Pixel } from "./pixels.js";
import "./new-tasks.css";

const WOOD = { N: "#a8652a", M: "#74401a", K: "#2b1509" };

const CHEST_BASE = [
  "KKKKKKKYYKKKKKKK",
  "KNNNNNKYYKNNNNNK",
  "KNNNNNNKKNNNNNNK",
  "KNMMMMMMMMMMMMNK",
  "KNNNNNNNNNNNNNNK",
  "KKKKKKKKKKKKKKKK",
];
const CHEST_CLOSED = [
  "................",
  "................",
  "..KKKKKKKKKKKK..",
  ".KNNNNNNNNNNNNK.",
  "KNNNNNNNNNNNNNNK",
  "KNMMMMMMMMMMMMNK",
  "KNNNNNNNNNNNNNNK",
  "KYYYYYYYYYYYYYYK",
  ...CHEST_BASE,
];
const CHEST_OPEN = [
  "..KKKKKKKKKKKK..",
  ".KNNNNNNNNNNNNK.",
  "KNMMMMMMMMMMMMNK",
  "KYYYYYYYYYYYYYYK",
  "KMKKKKKKKKKKKKMK",
  "KMKKYYKKKYWYKKMK",
  "KMYYWYYYYYYYYYMK",
  "KYYYYYYWYYYYWYYK",
  ...CHEST_BASE,
];
const SCROLL = [
  ".OOOOOOOOOO.",
  "OWWWWWWWWWWO",
  ".OWWWRRWWWO.",
  ".OWWWRRWWWO.",
  ".OWWWRRWWWO.",
  ".OWWWWWWWWO.",
  ".OWWWRRWWWO.",
  "OWWWWWWWWWWO",
  ".OOOOOOOOOO.",
];
const COIN = [".OO.", "OYWO", "OYYO", ".OO."];
const BANG = ["YY", "YY", "YY", "..", "YY"];

/** A chest drops in, rattles and bursts open, and a quest scroll rises out of the light. */
function QuestChest() {
  return (
    <>
      <div class="rnt-rays" />
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} class="rnt-coin" style={{ "--dx": `${(i - 3.5) * 2.6}rem`, "--n": i } as Record<string, string | number>}>
          <Pixel rows={COIN} size="1.4rem" />
        </span>
      ))}
      <div class="rnt-scroll">
        <Pixel rows={SCROLL} size="100%" />
      </div>
      <div class="rnt-chest">
        <Pixel rows={CHEST_OPEN} size="100%" colors={WOOD} class="rnt-open" />
        <Pixel rows={CHEST_CLOSED} size="100%" colors={WOOD} class="rnt-closed" />
      </div>
    </>
  );
}

export function RpgNewTasks(props: { tasks: Task[]; onConfirm: () => void; alerts?: preact.ComponentChildren }) {
  const n = props.tasks.length;
  return (
    <NewTasksOverlay
      {...props}
      title={n === 1 ? "NEW QUEST!" : "NEW QUESTS!"}
      subtitle={n === 1 ? "* You found a quest scroll in the chest." : `* You found ${n} quest scrolls in the chest.`}
      confirmLabel={n === 1 ? "Accept quest" : "Accept quests"}
      art={<QuestChest />}
      bullet={<Pixel rows={BANG} size="1.2rem" class="rpg-beat" />}
      upperDue
    />
  );
}
