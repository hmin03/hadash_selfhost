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

  it("refuses tasks from other projects and displays without a project", async () => {
    expect((await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/3", payload: { done: true } })).statusCode).toBe(403);
    expect(vik.tasks.find((t) => t.id === 3)?.done).toBe(false);
    expect((await app.inject({ method: "GET", url: "/api/displays/kidL/tasks" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/1", payload: { done: "yes" } })).statusCode).toBe(400);
  });
});
