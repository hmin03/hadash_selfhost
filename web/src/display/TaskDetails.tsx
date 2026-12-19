import { useCallback, useEffect, useState } from "preact/hooks";
import { dueInDays } from "../../../shared/tasks.js";
import type { Task } from "./data.js";
import "./event-details.css";
import "./task-details.css";

/** Vikunja's priority levels, 1 to 5. 0 means none was set. */
const PRIORITIES = ["", "Low", "Medium", "High", "Urgent", "Do now"];

/** Which task's details are open, by id, so the sheet follows the list as it refreshes. */
export function useTaskDetails(): { openId: number | null; show: (t: Task) => void; close: () => void } {
  const [openId, setOpenId] = useState<number | null>(null);
  const close = useCallback(() => setOpenId(null), []);
  const show = useCallback((t: Task) => setOpenId(t.id), []);
  return { openId, show, close };
}

/** "Today", "Tomorrow", "Overdue · Mon, Dec 15" or "Fri, Dec 26", with the time when one was set. */
export function describeDue(due: string, now: Date, locale?: string): string {
  const d = new Date(due);
  const inDays = dueInDays(due, now);
  if (inDays === null) return "";
  const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
  const time = hasTime ? d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) : "";
  const day =
    inDays === 0
      ? "Today"
      : inDays === 1
        ? "Tomorrow"
        : d.toLocaleDateString(locale, { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  const when = time ? `${day}, ${time}` : day;
  return inDays < 0 ? `Overdue · ${when}` : when;
}

/**
 * Details for one Vikunja task, with the button that checks it off or
 * reopens it. Closes on a tap outside, on the close button, after the
 * button is pressed, or after a minute so the tablet goes back to the dashboard.
 */
export function TaskDetails(props: {
  task: Task;
  onToggle: (task: Task, el: HTMLElement) => void;
  onClose: () => void;
  /** Button text, so a theme can speak in its own voice. */
  completeLabel?: string;
  reopenLabel?: string;
}) {
  const { task, onClose } = props;
  useEffect(() => {
    const t = setTimeout(onClose, 60_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [task.id, onClose]);
  const due = task.due ? describeDue(task.due, new Date()) : "";
  const overdue = !task.done && task.due !== null && (dueInDays(task.due, new Date()) ?? 0) < 0;
  const priority = PRIORITIES[task.priority] ?? "";
  return (
    <div class="ev-backdrop tk-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article class={`ev-sheet tk-sheet ${task.done ? "is-done" : ""}`} role="dialog" aria-modal="true" aria-label={task.title}>
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title tk-title">{task.title}</h2>
        {(due || priority || task.labels.length > 0 || task.done) && (
          <dl class="ev-facts">
            {task.done && (
              <>
                <dt>Status</dt>
                <dd>Done</dd>
              </>
            )}
            {due && (
              <>
                <dt>Due</dt>
                <dd class={overdue ? "tk-overdue" : ""}>{due}</dd>
              </>
            )}
            {priority && (
              <>
                <dt>Priority</dt>
                <dd class={task.priority >= 3 ? "tk-high" : ""}>{priority}</dd>
              </>
            )}
            {task.labels.length > 0 && (
              <>
                <dt>Labels</dt>
                <dd class="tk-labels">
                  {task.labels.map((l) => (
                    <span key={l} class="tk-label">
                      {l}
                    </span>
                  ))}
                </dd>
              </>
            )}
          </dl>
        )}
        {task.description && <p class="ev-notes">{task.description}</p>}
        <button
          type="button"
          class={`tk-toggle ${task.done ? "tk-toggle--reopen" : ""}`}
          onClick={(e) => {
            props.onToggle(task, e.currentTarget);
            onClose();
          }}
        >
          <span class="tk-toggle-icon" aria-hidden="true">
            {task.done ? "↺" : "✓"}
          </span>
          {task.done ? (props.reopenLabel ?? "Mark not done") : (props.completeLabel ?? "Complete")}
        </button>
      </article>
    </div>
  );
}
