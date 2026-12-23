/** Works out which tasks are new to a dashboard, so it can announce them until someone confirms. */

export interface SeenTask {
  id: number;
  done: boolean;
}

/**
 * Open tasks in view that nobody has confirmed yet. `seen` is null on a
 * display's very first load, when nothing counts as new.
 */
export function newTasks<T extends SeenTask>(seen: number[] | null, tasks: T[]): T[] {
  if (seen === null) return [];
  const known = new Set(seen);
  return tasks.filter((t) => !t.done && !known.has(t.id));
}

/**
 * The ids to remember once `tasks` is what the display shows.
 *
 * Unconfirmed tasks are left out, so they are announced again after a reload.
 * Tasks that left the view are forgotten, so one that comes back (a repeating
 * chore, or a due date moving into the look-ahead) is announced as new.
 */
export function rememberTasks(seen: number[] | null, tasks: SeenTask[]): number[] {
  if (seen === null) return tasks.map((t) => t.id);
  const known = new Set(seen);
  return tasks.filter((t) => t.done || known.has(t.id)).map((t) => t.id);
}
