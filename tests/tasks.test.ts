import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../server/src/app.js";
import { ConfigStore } from "../server/src/config/store.js";
import { startFakeVikunja, task } from "./fake-vikunja.js";

let app: FastifyInstance;
let vik: Awaited<ReturnType<typeof startFakeVikunja>>;

beforeAll(async () => {
  vik = await startFakeVikunja("vtoken", [
    task(1, "Feed the cat", 7),
    task(2, "Make bed", 7, true),
    task(3, "Pay taxes", 8),
  ]);
  const dir = await mkdtemp(path.join(tmpdir(), "hadash-tasks-"));
  // Seed config directly, as the admin page would.
  const store = await ConfigStore.open(dir);
  const cfg = store.get();
  cfg.connections.vikunja = { url: vik.url, token: "vtoken" };
  cfg.displays.find((d) => d.id === "kidS")!.vikunjaProjectId = 7;
  await store.update(cfg);
  app = await buildApp({ dataDir: dir });
});

afterAll(async () => {
  await app.close();
  await vik.close();
});

describe("display task endpoints", () => {
  it("lists open and finished-today tasks from the display's project only, without details", async () => {
    const res = await app.inject({ method: "GET", url: "/api/displays/kidS/tasks" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.map((t: { title: string }) => t.title)).toEqual(["Feed the cat", "Make bed"]);
    expect(body[0]).toEqual({ id: 1, title: "Feed the cat", done: false, due: null, priority: 0 });
    expect(res.body).not.toContain("private notes");
    expect(vik.requests.some((r) => r.url.includes("/views/71/tasks"))).toBe(true);
  });

  it("checks off a task and sends the full task back to Vikunja", async () => {
    const res = await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/1", payload: { done: true } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 1, done: true });
    const post = vik.requests.find((r) => r.method === "POST");
    expect(post?.body).toMatchObject({ id: 1, title: "Feed the cat", description: "private notes", done: true });
  });

  it("applies the display's due-date look-ahead", async () => {
    const today = new Date();
    const inDays = (n: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, 12).toISOString();
    vik.tasks.push(
      { ...task(10, "Due in 2 days", 7), due_date: inDays(2) },
      { ...task(11, "Due in 10 days", 7), due_date: inDays(10) },
      task(12, "Water plants", 7),
    );
    const titlesWith = async (patch: { taskDays: number; showUndatedTasks: boolean }) => {
      const dir = await mkdtemp(path.join(tmpdir(), "hadash-tasks-"));
      const store = await ConfigStore.open(dir);
      const cfg = store.get();
      cfg.connections.vikunja = { url: vik.url, token: "vtoken" };
      Object.assign(cfg.displays.find((d) => d.id === "kidS")!, { vikunjaProjectId: 7, ...patch });
      await store.update(cfg);
      const a = await buildApp({ dataDir: dir });
      try {
        return (await a.inject({ method: "GET", url: "/api/displays/kidS/tasks" })).json().map((t: { title: string }) => t.title);
      } finally {
        await a.close();
      }
    };
    try {
      const open = ["Water plants", "Due in 2 days", "Due in 10 days"];
      expect((await titlesWith({ taskDays: 0, showUndatedTasks: true })).filter((t: string) => open.includes(t))).toEqual(open);
      expect(await titlesWith({ taskDays: 3, showUndatedTasks: true })).not.toContain("Due in 10 days");
      expect(await titlesWith({ taskDays: 3, showUndatedTasks: true })).toEqual(expect.arrayContaining(["Due in 2 days", "Water plants"]));
      const noUndated = await titlesWith({ taskDays: 3, showUndatedTasks: false });
      expect(noUndated).toContain("Due in 2 days");
      expect(noUndated).not.toContain("Water plants");
    } finally {
      vik.tasks.splice(-3);
    }
  });

  it("refuses tasks from other projects and displays without a project", async () => {
    expect((await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/3", payload: { done: true } })).statusCode).toBe(403);
    expect(vik.tasks.find((t) => t.id === 3)?.done).toBe(false);
    expect((await app.inject({ method: "GET", url: "/api/displays/kidL/tasks" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/1", payload: { done: "yes" } })).statusCode).toBe(400);
  });
});
