import { describe, expect, it } from "vitest";
import { newTasks, rememberTasks } from "../shared/new-tasks.js";

const open = (id: number) => ({ id, done: false });
const done = (id: number) => ({ id, done: true });
const ids = (list: { id: number }[]) => list.map((t) => t.id);

describe("new task announcements", () => {
  it("announces nothing on a display's first load", () => {
    expect(newTasks(null, [open(1), open(2)])).toEqual([]);
    expect(rememberTasks(null, [open(1), open(2)])).toEqual([1, 2]);
  });

  it("announces the first task added to an empty list", () => {
    const seen = rememberTasks(null, []);
    expect(ids(newTasks(seen, [open(1)]))).toEqual([1]);
  });

  it("keeps announcing a task on every refresh until it is confirmed", () => {
    const tasks = [open(1), open(2)];
    let seen = rememberTasks([1], tasks);
    seen = rememberTasks(seen, tasks);
    expect(ids(newTasks(seen, tasks))).toEqual([2]);
    seen = rememberTasks([...seen, 2], tasks);
    expect(newTasks(seen, tasks)).toEqual([]);
  });

  it("doesn't announce a task that is already done, even if it is reopened", () => {
    const seen = rememberTasks([], [done(3)]);
    expect(newTasks([], [done(3)])).toEqual([]);
    expect(newTasks(seen, [open(3)])).toEqual([]);
  });

  it("announces a task again when it leaves the view and comes back", () => {
    const seen = rememberTasks([1, 2], [open(1)]);
    expect(ids(newTasks(seen, [open(1), open(2)]))).toEqual([2]);
  });
});
