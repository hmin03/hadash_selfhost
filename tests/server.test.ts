import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, type Server } from "node:http";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { buildApp } from "../server/src/app.js";
import { SECRET_MASK, type AppConfig } from "../shared/types.js";
import { startFakeHa } from "./fake-ha.js";

const TOKEN = "super-secret-ha-token";

let app: FastifyInstance;
let base: string;
let ha: Awaited<ReturnType<typeof startFakeHa>>;
let cookie = "";
let cartoServer: Server;
const cartoRequests: string[] = [];
const CARTO_KEY = "carto-secret-key";

async function call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}${url}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}

/** Open the display proxy and collect messages. */
async function openProxy(display: string) {
  const ws = new WebSocket(`${base.replace("http", "ws")}/api/ha/ws?display=${display}`);
  const messages: Record<string, unknown>[] = [];
  const waiters: { pred: (m: Record<string, unknown>) => boolean; resolve: (m: Record<string, unknown>) => void }[] = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d.toString());
    messages.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  const next = (pred: (m: Record<string, unknown>) => boolean) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      const found = messages.find(pred);
      if (found) return resolve(found);
      waiters.push({ pred, resolve });
      setTimeout(() => reject(new Error("timeout waiting for message")), 3000);
    });
  return { ws, messages, next };
}

beforeAll(async () => {
  ha = await startFakeHa(TOKEN);
  // Fake CARTO: a tile for the right key, CARTO's "API KEY REQUIRED" 401 otherwise.
  cartoServer = createServer((req, res) => {
    cartoRequests.push(req.url ?? "");
    const ok = new URL(req.url ?? "/", "http://x").searchParams.get("key") === CARTO_KEY;
    res.writeHead(ok ? 200 : 401, { "content-type": "image/png" }).end(ok ? "PNGDATA" : "");
  });
  await new Promise<void>((r) => cartoServer.listen(0, "127.0.0.1", r));
  const dir = await mkdtemp(path.join(tmpdir(), "hadash-it-"));
  app = await buildApp({
    dataDir: dir,
    cartoBaseUrl: `http://127.0.0.1:${(cartoServer.address() as AddressInfo).port}`,
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await app.close();
  await ha.close();
  cartoServer.close();
});

describe("admin", () => {
  it("requires setting a password, then a session", async () => {
    expect((await call("GET", "/api/admin/config")).status).toBe(401);
    expect((await call("GET", "/api/admin/status")).body).toMatchObject({ needsSetup: true, loggedIn: false });
    expect((await call("POST", "/api/admin/setup", { password: "short" })).status).toBe(400);

    const setup = await call("POST", "/api/admin/setup", { password: "correct horse" });
    expect(setup.status).toBe(200);
    cookie = setup.headers.get("set-cookie")!.split(";")[0]!;
    expect((await call("GET", "/api/admin/status")).body).toMatchObject({ needsSetup: false, loggedIn: true });

    // A second setup can't replace the password.
    expect((await call("POST", "/api/admin/setup", { password: "another one" })).status).toBe(409);
  });

  it("refuses cross-site writes", async () => {
    const res = await call("PUT", "/api/admin/config", {}, { origin: "http://evil.example" });
    expect(res.status).toBe(403);
  });

  it("rejects wrong passwords and locks out after repeated failures", async () => {
    const saved = cookie;
    cookie = "";
    for (let i = 0; i < 5; i++) expect((await call("POST", "/api/admin/login", { password: "nope" })).status).toBe(401);
    expect((await call("POST", "/api/admin/login", { password: "correct horse" })).status).toBe(429);
    cookie = saved;
  });

  it("saves config, masks the token, and loads the HA catalog", async () => {
    const cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.connections.ha = { url: ha.url, token: TOKEN };
    const kid = cfg.displays.find((d) => d.id === "kidS")!;
    kid.entities = ["light.kids_room", "media_player.ma_kitchen", "media_player.tv"];
    kid.calendars = ["calendar.family"];
    const saved = await call("PUT", "/api/admin/config", cfg);
    expect(saved.status).toBe(200);
    expect(saved.body.connections.ha.token).toBe(SECRET_MASK);
    expect(JSON.stringify((await call("GET", "/api/admin/config")).body)).not.toContain(TOKEN);

    const test = await call("POST", "/api/admin/test/ha", { url: ha.url, token: SECRET_MASK });
    expect(test.body).toMatchObject({ ok: true });

    const catalog = await call("GET", "/api/admin/ha/catalog");
    expect(catalog.body.areas).toEqual([{ area_id: "kids_room", name: "Kids room" }]);
    const ids = catalog.body.entities.map((e: { entity_id: string }) => e.entity_id);
    expect(ids).toContain("light.kids_room");
    expect(ids).not.toContain("light.hidden");
    expect(catalog.body.entities.find((e: { entity_id: string }) => e.entity_id === "light.kids_room").area_id).toBe("kids_room");
  });
});

describe("display API and HA proxy", () => {
  it("serves public display config without secrets", async () => {
    const res = await call("GET", "/api/displays/kidS");
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    expect((await call("GET", "/api/displays/nope")).status).toBe(404);
  });

  it("authenticates upstream with the stored token and filters service calls", async () => {
    const { ws, next, messages } = await openProxy("kidS");
    await next((m) => m.type === "auth_ok");

    ws.send(JSON.stringify({ id: 1, type: "call_service", domain: "light", service: "toggle", target: { entity_id: "light.kids_room" } }));
    expect(await next((m) => m.id === 1)).toMatchObject({ success: true });

    ws.send(JSON.stringify({ id: 2, type: "call_service", domain: "lock", service: "unlock", target: { entity_id: "lock.front_door" } }));
    expect(await next((m) => m.id === 2)).toMatchObject({ success: false, error: { code: "not_allowed" } });

    ws.send(JSON.stringify({ id: 3, type: "config/entity_registry/update", entity_id: "light.kids_room" }));
    expect(await next((m) => m.id === 3)).toMatchObject({ success: false });

    // HA saw the token from the server; the browser never did, and refused messages never reached HA.
    expect(ha.received.some((m) => m.type === "auth" && m.access_token === TOKEN)).toBe(true);
    expect(JSON.stringify(messages)).not.toContain(TOKEN);
    expect(ha.received.some((m) => m.type === "config/entity_registry/update")).toBe(false);
    ws.close();
  });

  it("rejects unknown displays", async () => {
    const { next } = await openProxy("ghost");
    expect(await next((m) => m.type === "auth_invalid")).toBeTruthy();
  });
});

describe("media player API", () => {
  const media = (path: string) => call("GET", `/api/displays/kidS/media/${path}`);

  it("only serves media players configured for the display", async () => {
    expect((await media("library?entity=media_player.office&type=playlist")).status).toBe(404);
    expect((await media("library?entity=light.kids_room&type=playlist")).status).toBe(404);
    expect((await call("GET", "/api/displays/kidL/media/info?entity=media_player.ma_kitchen")).status).toBe(404);
    expect((await media("library?entity=media_player.ma_kitchen&type=bogus")).status).toBe(400);
  });

  it("tells Music Assistant players from others", async () => {
    expect((await media("info?entity=media_player.ma_kitchen")).body).toEqual({ musicAssistant: true });
    expect((await media("info?entity=media_player.tv")).body).toEqual({ musicAssistant: false });
    const res = await media("library?entity=media_player.tv&type=playlist");
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("not_music_assistant");
  });

  it("lists the library through the Music Assistant config entry and proxies its images", async () => {
    const res = await media("library?entity=media_player.ma_kitchen&type=playlist&favorite=1");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ uri: "library://playlist/1", kind: "playlist", name: "playlist 1", favorite: true });
    const call = ha.received.findLast((m) => m.type === "call_service" && m.service === "get_library") as Record<string, any>;
    expect(call.service_data).toMatchObject({ config_entry_id: "ma_entry", media_type: "playlist", favorite: true });

    const image = res.body[0].image as string;
    expect(image).toMatch(/^\/api\/media\/image\//);
    const img = await fetch(`${base}${image}`);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(await img.text()).toBe("IMG:/img/playlist-1.jpg");
    expect((await fetch(`${base}/api/media/image/not-a-key`)).status).toBe(404);
  });

  it("searches and labels tracks with their artist and album", async () => {
    expect((await media("search?entity=media_player.ma_kitchen&q=")).status).toBe(400);
    const res = await media("search?entity=media_player.ma_kitchen&q=queen");
    expect(res.status).toBe(200);
    expect(res.body.artists[0]).toMatchObject({ name: "artist 7" });
    // The track has no image of its own, so it uses its album's.
    expect(res.body.tracks[0]).toMatchObject({ name: "track 3", subtitle: "artist 7 · album 4" });
    expect(res.body.tracks[0].image).toMatch(/^\/api\/media\/image\//);
  });

  it("reads the queue from the playing item on", async () => {
    const res = await media("queue?entity=media_player.ma_kitchen");
    expect(res.body).toMatchObject({ shuffle: true, repeat: "all", currentIndex: 5, total: 40 });
    expect(res.body.items.map((i: { queueItemId: string }) => i.queueItemId)).toEqual(["qi5", "qi6"]);
    const call = ha.received.findLast((m) => m.type === "call_service" && m.service === "get_queue") as Record<string, any>;
    expect(call.service_data).toEqual({ limit: 30, offset: 5 });
  });

  it("serves cover art from HA's media player proxy with the stored token", async () => {
    const res = await fetch(`${base}/api/displays/kidS/media/art?entity=media_player.ma_kitchen&v=x`);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ARTDATA");
  });
});

describe("CARTO base map tiles", () => {
  it("adds the saved key server-side and never shows it to displays", async () => {
    expect((await call("GET", "/api/tiles/carto/7/37/48.png")).status).toBe(404);
    expect((await call("GET", "/api/displays/frame")).body.hasCartoKey).toBe(false);

    const cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.connections.carto = { apiKey: ` ${CARTO_KEY} ` };
    const saved = await call("PUT", "/api/admin/config", cfg);
    expect(saved.body.connections.carto.apiKey).toBe(SECRET_MASK);

    // Saving the form again with the mask keeps the key.
    await call("PUT", "/api/admin/config", saved.body);

    const pub = await call("GET", "/api/displays/frame");
    expect(pub.body.hasCartoKey).toBe(true);
    expect(JSON.stringify(pub.body)).not.toContain(CARTO_KEY);

    const res = await fetch(`${base}/api/tiles/carto/7/37/48@2x.png`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(await res.text()).toBe("PNGDATA");
    expect(cartoRequests.at(-1)).toBe(`/dark_all/7/37/48@2x.png?key=${CARTO_KEY}`);

    // The second request comes from the cache.
    const before = cartoRequests.length;
    expect((await fetch(`${base}/api/tiles/carto/7/37/48@2x.png`)).status).toBe(200);
    expect(cartoRequests.length).toBe(before);

    expect((await call("GET", "/api/tiles/carto/7/200/48.png")).status).toBe(400);
    expect((await call("GET", "/api/tiles/carto/7/37/../48.png")).status).not.toBe(200);
  });

  it("reports a rejected key as a bad gateway", async () => {
    const cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.connections.carto = { apiKey: "wrong" };
    await call("PUT", "/api/admin/config", cfg);
    expect((await call("GET", "/api/tiles/carto/7/37/48.png")).status).toBe(502);
  });
});

describe("logging", () => {
  it("needs a login", async () => {
    const saved = cookie;
    cookie = "";
    expect((await call("GET", "/api/admin/logs")).status).toBe(401);
    expect((await call("PUT", "/api/admin/logs/level", { level: "debug" })).status).toBe(401);
    const stream = await fetch(`${base}/api/admin/logs/stream`);
    expect(stream.status).toBe(401);
    cookie = saved;
  });

  it("keeps recent lines and changes the level", async () => {
    await call("GET", "/api/displays");
    const res = await call("GET", "/api/admin/logs");
    expect(res.body.level).toBe("info");
    const urls = res.body.entries.map((e: { data?: { req?: { url?: string } } }) => e.data?.req?.url);
    expect(urls).toContain("/api/displays");
    // Secrets never reach the log.
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);

    expect((await call("PUT", "/api/admin/logs/level", { level: "loud" })).status).toBe(400);
    expect((await call("PUT", "/api/admin/logs/level", { level: "warn" })).body).toEqual({ level: "warn" });
    const last = (await call("GET", "/api/admin/logs")).body.entries.at(-1).seq;
    await call("GET", "/api/displays");
    const after = (await call("GET", "/api/admin/logs")).body;
    expect(after.level).toBe("warn");
    expect(after.entries.filter((e: { seq: number }) => e.seq > last)).toEqual([]);

    await call("PUT", "/api/admin/logs/level", { level: "info" });
    expect((await call("DELETE", "/api/admin/logs")).status).toBe(200);
  });

  it("streams new lines live", async () => {
    const abort = new AbortController();
    const res = await fetch(`${base}/api/admin/logs/stream?since=999999999`, { headers: { cookie }, signal: abort.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    await call("GET", "/api/displays/nope");
    let text = "";
    const deadline = Date.now() + 3000;
    while (!text.includes("/api/displays/nope") && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    abort.abort();
    expect(text).toMatch(/^id: \d+\ndata: \{/m);
    expect(text).toContain("/api/displays/nope");
  });
});
