import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../server/src/app.js";
import { ConfigStore } from "../server/src/config/store.js";
import { normalizeConfig } from "../server/src/config/normalize.js";
import { descriptionText } from "../server/src/integrations/vikunja.js";
import { defaultConfig, SECRET_MASK } from "../shared/types.js";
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
  cfg.connections.vikunja = { url: vik.url };
  Object.assign(cfg.displays.find((d) => d.id === "kidS")!, { vikunjaProjectIds: [7], vikunjaToken: "vtoken" });
  // kidL picks a project but has the wrong token, so it can't reach Vikunja.
  Object.assign(cfg.displays.find((d) => d.id === "kidL")!, { vikunjaProjectIds: [7], vikunjaToken: "other" });
  await store.update(cfg);
  app = await buildApp({ dataDir: dir });
});

afterAll(async () => {
  await app.close();
  await vik.close();
});

describe("display task endpoints", () => {
  it("lists open and finished-today tasks from the display's project only, with notes as plain text", async () => {
    const res = await app.inject({ method: "GET", url: "/api/displays/kidS/tasks" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.map((t: { title: string }) => t.title)).toEqual(["Feed the cat", "Make bed"]);
    expect(body[0]).toEqual({ id: 1, title: "Feed the cat", done: false, due: null, priority: 0, description: "private notes", labels: [] });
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
      cfg.connections.vikunja = { url: vik.url };
      Object.assign(cfg.displays.find((d) => d.id === "kidS")!, { vikunjaProjectIds: [7], vikunjaToken: "vtoken", ...patch });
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
    expect((await app.inject({ method: "GET", url: "/api/displays/parentS/tasks" })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/api/displays/kidS/tasks/1", payload: { done: "yes" } })).statusCode).toBe(400);
  });
});

describe("several Vikunja projects on one display", () => {
  it("lists tasks from every chosen project and ticks off tasks in any of them", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hadash-tasks-"));
    const store = await ConfigStore.open(dir);
    const cfg = store.get();
    cfg.connections.vikunja = { url: vik.url };
    Object.assign(cfg.displays.find((d) => d.id === "kidS")!, { vikunjaProjectIds: [8, 7], vikunjaToken: "vtoken" });
    await store.update(cfg);
    const a = await buildApp({ dataDir: dir });
    try {
      const titles = (await a.inject({ method: "GET", url: "/api/displays/kidS/tasks" })).json().map((t: { title: string }) => t.title);
      expect(titles).toEqual(expect.arrayContaining(["Pay taxes", "Feed the cat", "Make bed"]));
      expect(titles.indexOf("Pay taxes")).toBeLessThan(titles.indexOf("Feed the cat"));
      const res = await a.inject({ method: "POST", url: "/api/displays/kidS/tasks/3", payload: { done: true } });
      expect(res.statusCode).toBe(200);
      expect(vik.tasks.find((t) => t.id === 3)?.done).toBe(true);
    } finally {
      vik.tasks.find((t) => t.id === 3)!.done = false;
      await a.close();
    }
  });

  it("reads an old single project as a list of one", () => {
    const base = defaultConfig() as unknown as { displays: Record<string, unknown>[] };
    const kidS = base.displays.find((d) => d.id === "kidS")!;
    delete kidS.vikunjaProjectIds;
    kidS.vikunjaProjectId = 7;
    expect(normalizeConfig(base).displays.find((d) => d.id === "kidS")!.vikunjaProjectIds).toEqual([7]);
    kidS.vikunjaProjectIds = [7, 7, -1, "x", 9];
    expect(normalizeConfig(base).displays.find((d) => d.id === "kidS")!.vikunjaProjectIds).toEqual([7, 9]);
  });
});

describe("Vikunja tokens per display", () => {
  it("uses each display's own token", async () => {
    const res = await app.inject({ method: "GET", url: "/api/displays/kidL/tasks" });
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toMatch(/token/i);
  });

  it("keeps the tokens out of the public display config", async () => {
    const pub = (await app.inject({ method: "GET", url: "/api/displays/kidS" })).json();
    expect(JSON.stringify(pub)).not.toContain("vtoken");
    expect(pub.hasVikunja).toBe(true);
    expect((await app.inject({ method: "GET", url: "/api/displays/parentS" })).json().hasVikunja).toBe(false);
  });

  it("masks the tokens for the admin page and keeps them on a masked save", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hadash-tasks-"));
    const store = await ConfigStore.open(dir);
    const cfg = store.get();
    cfg.displays.find((d) => d.id === "kidS")!.vikunjaToken = "vtoken";
    await store.update(cfg);
    const masked = store.masked();
    expect(masked.displays.find((d) => d.id === "kidS")!.vikunjaToken).toBe(SECRET_MASK);
    expect(masked.displays.find((d) => d.id === "kidL")!.vikunjaToken).toBe("");
    await store.update(masked);
    expect(store.get().displays.find((d) => d.id === "kidS")!.vikunjaToken).toBe("vtoken");
  });

  it("moves an old shared token onto the displays that show tasks", () => {
    const base = defaultConfig();
    base.displays.find((d) => d.id === "kidS")!.vikunjaProjectIds = [7];
    const legacy = { ...base, connections: { ...base.connections, vikunja: { url: "http://v:3456", token: "shared" } } };
    const c = normalizeConfig(legacy);
    expect(c.displays.find((d) => d.id === "kidS")!.vikunjaToken).toBe("shared");
    expect(c.displays.find((d) => d.id === "kidL")!.vikunjaToken).toBe("");
    expect(c.connections.vikunja).toEqual({ url: "http://v:3456" });
  });
});

describe("task notes from Vikunja", () => {
  it("turns editor HTML into plain text with line breaks, bullets and checkboxes", () => {
    const html =
      '<p>Wipe the <strong>table</strong> &amp; chairs</p><ul><li><p>Plates</p></li><li><p>Cups</p></li></ul>' +
      '<ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked="checked"></label><div><p>Sweep</p></div></li></ul>' +
      "<p>Line one<br>Line two</p><script>alert(1)</script>";
    expect(descriptionText(html)).toBe("Wipe the table & chairs\n• Plates\n• Cups\n• ☑ Sweep\n\nLine one\nLine two");
    expect(descriptionText("")).toBe("");
    expect(descriptionText(null)).toBe("");
    expect(descriptionText("<p></p>")).toBe("");
  });

  it("sends label names", async () => {
    vik.tasks.push({ ...task(20, "Walk the dog", 7), labels: [{ title: "Outside" }, { title: "Pets" }] } as ReturnType<typeof task>);
    const res = await app.inject({ method: "GET", url: "/api/displays/kidS/tasks" });
    const walk = res.json().find((t: { id: number }) => t.id === 20);
    expect(walk.labels).toEqual(["Outside", "Pets"]);
  });
});
