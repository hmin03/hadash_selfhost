import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { newTasks, rememberTasks } from "../../../shared/new-tasks.js";
import type { Task } from "./data.js";
import { DueChip } from "./DueChip.js";
import "./new-tasks.css";

const storageKey = (displayId: string) => `hadash:seen-tasks:${displayId}`;

function loadSeen(displayId: string): number[] | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(displayId)) ?? "null");
    return Array.isArray(saved) ? saved.filter((id): id is number => typeof id === "number") : null;
  } catch {
    return null;
  }
}

function saveSeen(displayId: string, seen: number[]) {
  try {
    localStorage.setItem(storageKey(displayId), JSON.stringify(seen));
  } catch {
    /* no storage: new tasks are still announced until the next reload */
  }
}

/**
 * Tasks that joined this display's list and haven't been confirmed. What has
 * been seen is kept on the tablet, so a reload doesn't lose an announcement.
 * `?newtasks=test` in the URL announces the first few open tasks as a preview.
 */
export function useNewTasks(displayId: string, tasks: Task[] | null): { fresh: Task[]; confirm: () => void } {
  const [preview, setPreview] = useState(() => new URLSearchParams(location.search).get("newtasks") === "test");
  const [seen, setSeen] = useState(() => loadSeen(displayId));

  useEffect(() => {
    if (!tasks) return;
    const next = rememberTasks(seen, tasks);
    if (JSON.stringify(next) === JSON.stringify(seen)) return;
    saveSeen(displayId, next);
    setSeen(next);
  }, [displayId, tasks, seen]);

  const fresh = useMemo(() => {
    if (!tasks) return [];
    return preview ? tasks.filter((t) => !t.done).slice(0, 3) : newTasks(seen, tasks);
  }, [tasks, seen, preview]);

  const confirm = useCallback(() => {
    if (preview) return setPreview(false);
    const next = [...(seen ?? []), ...fresh.map((t) => t.id)];
    saveSeen(displayId, next);
    setSeen(next);
  }, [displayId, seen, fresh, preview]);

  return { fresh, confirm };
}

/** Long enough for the arrival to play, and for a tap meant for the dashboard not to confirm by accident. */
const READY_MS = 1800;
const LEAVE_MS = 450;

/**
 * Full-screen announcement of new tasks. Unlike the other sheets it has no
 * close button, timeout or tap-outside: it stays until the confirm button is
 * pressed. Each theme supplies the art, the words and the animation.
 */
export function NewTasksOverlay(props: {
  tasks: Task[];
  onConfirm: () => void;
  title: string;
  subtitle: string;
  confirmLabel: string;
  art: preact.ComponentChildren;
  /** Falling or drifting decoration behind the card. */
  backdrop?: preact.ComponentChildren;
  bullet?: preact.ComponentChildren;
  /** Smart home alerts, repeated here because this covers the dashboard's own. */
  alerts?: preact.ComponentChildren;
  upperDue?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const t = setTimeout(() => setReady(true), READY_MS);
    return () => {
      clearTimeout(t);
      clearTimeout(leaveTimer.current);
    };
  }, []);

  const press = () => {
    // Confirms what is listed now; a task arriving during the exit is announced next.
    const { onConfirm } = props;
    setLeaving(true);
    leaveTimer.current = setTimeout(() => {
      setLeaving(false);
      onConfirm();
    }, LEAVE_MS);
  };

  return (
    <div class={`nt ${leaving ? "is-leaving" : ""}`} role="dialog" aria-modal="true" aria-label={props.title}>
      <div class="nt-backdrop" aria-hidden="true">
        {props.backdrop}
      </div>
      {props.alerts}
      <div class="nt-stage">
        <div class="nt-art" aria-hidden="true">
          {props.art}
        </div>
        <div class="nt-card">
          <h2 class="nt-title">{props.title}</h2>
          <p class="nt-sub">{props.subtitle}</p>
          <ul class="nt-list">
            {props.tasks.map((t, i) => (
              <li key={t.id} class="nt-task" style={{ "--i": Math.min(i, 6) } as Record<string, number>}>
                {props.bullet && <span class="nt-bullet">{props.bullet}</span>}
                <span class="nt-task-title">{t.title}</span>
                <DueChip due={t.due} class="nt-due" upper={props.upperDue} />
              </li>
            ))}
          </ul>
          <button type="button" class="nt-ok" onClick={press} disabled={!ready || leaving}>
            {props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
