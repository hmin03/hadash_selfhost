/** Look-ahead for Vikunja tasks by due date, shared by the server and the dashboards. */

export interface DueTask {
  done: boolean;
  due: string | null;
}

const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Whole days from today to the task's due day: 0 today, 1 tomorrow, negative when overdue. */
export function dueInDays(due: string | null, now: Date): number | null {
  if (!due) return null;
  const d = new Date(due);
  if (Number.isNaN(d.getTime())) return null;
  return Math.round((midnight(d).getTime() - midnight(now).getTime()) / 86_400_000);
}

/**
 * Keep the tasks a display should show.
 *
 * `days` 0 keeps every open task. Otherwise an open task is kept when it is
 * due before the end of the look-ahead (overdue included: 1 means today), or
 * when it has no due date and `includeUndated` is on. Tasks already done
 * (the server only sends those finished today) are always kept, so progress
 * bars still count them.
 *
 * Open tasks are ordered by due day, overdue and undated first, keeping the
 * incoming order within a day.
 */
export function filterTasksByDue<T extends DueTask>(tasks: T[], now: Date, days: number, includeUndated: boolean): T[] {
  const kept = tasks.filter((t) => {
    if (t.done || days <= 0) return true;
    const inDays = dueInDays(t.due, now);
    if (inDays === null) return includeUndated;
    return inDays < days;
  });
  const order = (t: T) => Math.max(0, dueInDays(t.due, now) ?? 0);
  return kept
    .map((t, i) => ({ t, i }))
    .sort((a, b) => order(a.t) - order(b.t) || a.i - b.i)
    .map(({ t }) => t);
}

/**
 * Short due label for an open task on a dashboard: "" for today or no due date,
 * "Overdue", "Tomorrow", a weekday within the week, otherwise "Dec 28".
 */
export function dueLabel(due: string | null, now: Date, locale?: string): string {
  const inDays = dueInDays(due, now);
  if (inDays === null || inDays === 0) return "";
  if (inDays < 0) return "Overdue";
  if (inDays === 1) return "Tomorrow";
  const d = new Date(due!);
  if (inDays < 7) return d.toLocaleDateString(locale, { weekday: "short" });
  return d.toLocaleDateString(locale, { month: "short", day: "numeric" });
}
