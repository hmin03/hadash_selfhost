import { dueLabel } from "../../../shared/tasks.js";

/** Small "Tomorrow" / "Fri" / "Overdue" tag for a task that isn't due today. */
export function DueChip(props: { due: string | null; class: string; upper?: boolean }) {
  const label = dueLabel(props.due, new Date());
  if (!label) return null;
  return (
    <span class={`${props.class} ${label === "Overdue" ? "is-overdue" : ""}`}>
      {props.upper ? label.toUpperCase() : label}
    </span>
  );
}
