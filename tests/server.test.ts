import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, type Server } from "node:http";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { buildApp } from "../server/src/app.js";
import { AdminAuth, MAX_FAILURE_KEYS } from "../server/src/auth.js";
import { parseTrustProxy } from "../server/src/trust-proxy.js";
import { SECRET_MASK, type AppConfig } from "../shared/types.js";
import { startFakeHa } from "./fake-ha.js";
import { startFakeMa } from "./fake-ma.js";
import { startFakeVikunja } from "./fake-vikunja.js";

const TOKEN = "super-secret-ha-token";
const MA_KID_TOKEN = "ma-token-for-kidS";

let app: FastifyInstance;
let base: string;
let ha: Awaited<ReturnType<typeof startFakeHa>>;
let ma: Awaited<ReturnType<typeof startFakeMa>>;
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
  ma = await startFakeMa([MA_KID_TOKEN]);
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
  await ma.close();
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
    kid.entities = ["light.kids_room", "ma:kitchen", "ma:den", "media_player.ma_kitchen"];
    kid.musicAssistantToken = MA_KID_TOKEN;
    cfg.connections.musicAssistant = { url: ma.url };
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

  it("limits the entity subscription to the display's entities and resubscribes after edits", async () => {
    const { ws, next } = await openProxy("kidS");
    await next((m) => m.type === "auth_ok");
    ws.send(JSON.stringify({ id: 1, type: "subscribe_entities" }));
    await next((m) => m.id === 1 && m.type === "result");
    const sub = ha.received.filter((m) => m.type === "subscribe_entities").at(-1)!;
    expect(sub.entity_ids).toEqual(["calendar.family", "light.kids_room", "media_player.ma_kitchen", "sun.sun"]);

    // An edit that doesn't touch kidS's entities keeps the socket open...
    const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
    let cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.displays.find((d) => d.id === "kidL")!.entities = ["light.hidden"];
    await call("PUT", "/api/admin/config", cfg);
    expect(ws.readyState).toBe(WebSocket.OPEN);
    // ...one that does closes it so the dashboard reconnects with the new list.
    cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.displays.find((d) => d.id === "kidS")!.weatherEntity = "weather.home";
    await call("PUT", "/api/admin/config", cfg);
    expect(await closed).toBe(4005);

    cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    cfg.displays.find((d) => d.id === "kidS")!.weatherEntity = "";
    cfg.displays.find((d) => d.id === "kidL")!.entities = [];
    await call("PUT", "/api/admin/config", cfg);
  });

  it("rejects unknown displays", async () => {
    const { next } = await openProxy("ghost");
    expect(await next((m) => m.type === "auth_invalid")).toBeTruthy();
  });
});

describe("Vikunja on the admin page", () => {
  it("lists projects and tests the token for one display", async () => {
    const vik = await startFakeVikunja("kid-token", []);
    try {
      const cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
      cfg.connections.vikunja.url = vik.url;
      cfg.displays.find((d) => d.id === "kidS")!.vikunjaToken = "kid-token";
      const saved = await call("PUT", "/api/admin/config", cfg);
      expect(saved.status).toBe(200);
      expect(saved.body.displays.find((d: { id: string }) => d.id === "kidS").vikunjaToken).toBe(SECRET_MASK);
      expect(saved.body.connections.vikunja).toEqual({ url: vik.url });

      const projects = await call("POST", "/api/admin/vikunja/projects", { url: vik.url, token: SECRET_MASK, displayId: "kidS" });
      expect(projects.body.map((p: { title: string }) => p.title)).toEqual(["kidS chores", "Grown-up stuff"]);
      expect((await call("POST", "/api/admin/test/vikunja", { url: vik.url, token: SECRET_MASK, displayId: "kidS" })).body.ok).toBe(true);
      // kidL has no token of its own, so the masked value finds nothing.
      expect((await call("POST", "/api/admin/vikunja/projects", { url: vik.url, token: SECRET_MASK, displayId: "kidL" })).status).toBe(400);
      expect((await call("POST", "/api/admin/test/vikunja", { url: vik.url, token: "wrong", displayId: "kidL" })).status).toBe(502);
    } finally {
      await vik.close();
    }
  });
});

describe("media players", () => {
  const media = (path: string, display = "kidS") => call("GET", `/api/displays/${display}/media/${path}`);
  const command = (body: Record<string, unknown>, display = "kidS") => call("POST", `/api/displays/${display}/media/command`, body);

  it("keeps each display's Music Assistant token on the server", async () => {
    const cfg = (await call("GET", "/api/admin/config")).body as AppConfig;
    expect(cfg.displays.find((d) => d.id === "kidS")!.musicAssistantToken).toBe(SECRET_MASK);
    expect(cfg.connections.musicAssistant.url).toBe(ma.url);
    // Saving the masked config keeps the stored token.
    expect((await call("PUT", "/api/admin/config", cfg)).status).toBe(200);
    const pub = (await call("GET", "/api/displays/kidS")).body;
    expect(JSON.stringify(pub)).not.toContain(MA_KID_TOKEN);
    expect(pub.hasMusicAssistant).toBe(true);
    expect((await call("GET", "/api/displays/kidL")).body.hasMusicAssistant).toBe(false);
  });

  it("lists Music Assistant players for the room control picker, and tests a display's token", async () => {
    const players = await call("POST", "/api/admin/musicassistant/players", { url: ma.url, token: SECRET_MASK, displayId: "kidS" });
    expect(players.body).toEqual([
      { id: "ma:den", name: "Den", available: true },
      { id: "ma:kitchen", name: "Kitchen speaker", available: true },
    ]);
    const test = await call("POST", "/api/admin/test/musicassistant", { url: ma.url, token: SECRET_MASK, displayId: "kidS" });
    expect(test.body).toMatchObject({ ok: true, message: "Connected to Fake MA 2.8.0. 3 players." });
    const bad = await call("POST", "/api/admin/test/musicassistant", { url: ma.url, token: "wrong", displayId: "kidS" });
    expect(bad.status).toBe(502);
    expect(bad.body.message).toMatch(/token/i);
  });

  it("only serves players configured for the display", async () => {
    expect((await media("library?entity=ma:den&type=playlist", "kidL")).status).toBe(404);
    expect((await media("library?entity=ma:office&type=playlist")).status).toBe(404);
    expect((await media("library?entity=ma:kitchen&type=bogus")).status).toBe(400);
    expect((await command({ entity: "ma:office", command: "next" })).status).toBe(404);
    expect((await command({ entity: "ma:kitchen", command: "explode" })).status).toBe(400);
    // A Home Assistant media player has no Music Assistant library.
    expect((await media("library?entity=media_player.ma_kitchen&type=playlist")).body.code).toBe("not_music_assistant");
  });

  it("lists the library with the display's own token, joining chunked results", async () => {
    const res = await media("library?entity=ma:kitchen&type=playlist");
    expect(res.status).toBe(200);
    expect(res.body.map((i: { uri: string }) => i.uri)).toEqual(["library://playlist/2", "library://playlist/1"]);
    expect(res.body[1]).toMatchObject({ kind: "playlist", name: "playlist 1", favorite: true });
    const sent = ma.received.findLast((m) => m.command === "music/playlists/library_items")!;
    expect(sent.token).toBe(MA_KID_TOKEN);

    const image = res.body[1].image as string;
    expect(image).toMatch(/^\/api\/media\/image\//);
    const img = await fetch(`${base}${image}`);
    expect(await img.text()).toBe("IMG:/img/playlist-1.jpg");
    expect((await fetch(`${base}/api/media/image/not-a-key`)).status).toBe(404);
  });

  it("searches and labels tracks with their artist and album", async () => {
    expect((await media("search?entity=ma:kitchen&q=")).status).toBe(400);
    const res = await media("search?entity=ma:kitchen&q=queen");
    expect(res.body.artists[0]).toMatchObject({ name: "artist 7" });
    // The track has no image of its own, so it uses its album's.
    expect(res.body.tracks[0]).toMatchObject({ name: "track 3", subtitle: "artist 7 · album 4" });
    expect(await (await fetch(`${base}${res.body.tracks[0].image}`)).text()).toBe("IMG:/img/album-4.jpg");
    expect(ma.received.findLast((m) => m.command === "music/search")!.args).toMatchObject({ search_query: "queen" });
  });

  it("reads the queue from the playing item on, with Music Assistant's image proxy", async () => {
    const res = await media("queue?entity=ma:kitchen");
    expect(res.body).toMatchObject({ shuffle: true, repeat: "all", currentIndex: 5, total: 40 });
    expect(res.body.items.map((i: { queueItemId: string }) => i.queueItemId)).toEqual(["qi5", "qi6"]);
    expect(ma.received.findLast((m) => m.command === "player_queues/items")!.args).toEqual({ queue_id: "kitchen", limit: 30, offset: 5 });
    expect(await (await fetch(`${base}${res.body.items[0].image}`)).text()).toBe("PROXY:/imageproxy/p5?size=300");
  });

  it("sends playback, volume and play commands to Music Assistant", async () => {
    const send = async (body: Record<string, unknown>) => {
      expect((await command({ entity: "ma:kitchen", ...body })).status).toBe(200);
      return ma.received.at(-1)!;
    };
    expect(await send({ command: "play_pause" })).toMatchObject({ command: "player_queues/play_pause", args: { queue_id: "kitchen" } });
    expect(await send({ command: "volume", level: 40 })).toMatchObject({ command: "players/cmd/volume_set", args: { player_id: "kitchen", volume_level: 40 } });
    expect(await send({ command: "repeat", mode: "one" })).toMatchObject({ command: "player_queues/repeat", args: { repeat_mode: "one" } });
    expect(await send({ command: "play_item", uri: "library://playlist/1", option: "replace" })).toMatchObject({
      command: "player_queues/play_media",
      args: { queue_id: "kitchen", media: ["library://playlist/1"], option: "replace" },
    });
    expect(await send({ command: "play_queue_item", queueItemId: "qi6" })).toMatchObject({ command: "player_queues/play_index", args: { index: "qi6" } });
  });

  it("streams live player state and pushes updates", async () => {
    const ctl = new AbortController();
    const res = await fetch(`${base}/api/displays/kidS/media/players`, { signal: ctl.signal });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    const nextState = async () => {
      for (;;) {
        const frame = buf.match(/data: (.*)\n\n/);
        if (frame) {
          buf = buf.slice(frame.index! + frame[0].length);
          return JSON.parse(frame[1]!);
        }
        const { value } = await reader.read();
        buf += decoder.decode(value);
      }
    };
    const first = await nextState();
    expect(Object.keys(first).sort()).toEqual(["ma:den", "ma:kitchen"]);
    expect(first["ma:kitchen"]).toMatchObject({ name: "Kitchen speaker", state: "playing", title: "Under Pressure", volume: 35, shuffle: true, repeat: "all", positionAt: 1_800_000_000_000 });
    expect(first["ma:kitchen"].image).toMatch(/^\/api\/media\/image\//);

    ma.emit("player_updated", "kitchen", { ...ma.players[0], playback_state: "paused", volume_level: 50 });
    const next = await nextState();
    expect(next["ma:kitchen"]).toMatchObject({ state: "paused", volume: 50 });
    ctl.abort();
  });

  it("serves HA cover art for Home Assistant media players", async () => {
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

  it("writes log files and saves retention settings", async () => {
    const before = (await call("GET", "/api/admin/logs/files")).body;
    expect(before.files).toMatchObject({ enabled: true, retentionDays: 14 });
    const current = before.list.find((f: { current: boolean }) => f.current);
    expect(current.name).toMatch(/^hadash-\d{4}-\d{2}-\d{2}\.log$/);

    const file = await fetch(`${base}/api/admin/logs/files/${current.name}`, { headers: { cookie } });
    expect(file.headers.get("content-disposition")).toContain("attachment");
    expect(await file.text()).toContain('"msg":"incoming request"');
    expect((await call("GET", "/api/admin/logs/files/config.json")).status).toBe(404);

    const saved = await call("PUT", "/api/admin/logs/files", { enabled: true, retentionDays: 3, maxFileMB: 0, maxTotalMB: 50 });
    expect(saved.body.files).toEqual({ enabled: true, retentionDays: 3, maxFileMB: 1, maxTotalMB: 50 });
    expect((await call("GET", "/api/admin/logs")).body.files.retentionDays).toBe(3);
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

describe("admin login rate limiting", () => {
  let rlApp: FastifyInstance;
  let rlBase: string;

  beforeAll(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hadash-rl-"));
    rlApp = await buildApp({ dataDir: dir });
    await rlApp.listen({ port: 0, host: "127.0.0.1" });
    rlBase = `http://127.0.0.1:${(rlApp.server.address() as AddressInfo).port}`;
    // Login is refused with 409 until a password exists.
    await fetch(`${rlBase}/api/admin/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "correct horse" }),
    });
  });

  afterAll(async () => {
    await rlApp.close();
  });

  async function login(password: string, headers: Record<string, string> = {}) {
    const res = await fetch(`${rlBase}/api/admin/login`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ password }),
    });
    return res.status;
  }

  it("ignores spoofed X-Forwarded-For by default", async () => {
    // Every attempt claims a different client address; the lockout must still
    // engage, because req.ip is the socket address unless trustProxy is on.
    for (let i = 0; i < 5; i++) {
      expect(await login("nope", { "x-forwarded-for": `203.0.113.${i + 1}` })).toBe(401);
    }
    // Locked out: even the correct password from a "new" address is refused.
    expect(await login("correct horse", { "x-forwarded-for": "203.0.113.99" })).toBe(429);
  });

  it("tells clients apart behind a trusted proxy, and ignores addresses they made up", async () => {
    const proxyApp = await buildApp({
      dataDir: await mkdtemp(path.join(tmpdir(), "hadash-rl2-")),
      adminPassword: "correct horse",
      trustProxy: ["10.0.0.2"],
    });
    const attempt = async (password: string, remoteAddress: string, xff: string) =>
      (await proxyApp.inject({ method: "POST", url: "/api/admin/login", remoteAddress, headers: { "x-forwarded-for": xff }, payload: { password } }))
        .statusCode;
    try {
      // The proxy appends the real address to whatever the client sent.
      for (let i = 0; i < 5; i++) expect(await attempt("nope", "10.0.0.2", `203.0.113.${i}, 192.168.1.50`)).toBe(401);
      expect(await attempt("correct horse", "10.0.0.2", "203.0.113.99, 192.168.1.50")).toBe(429);
      // Someone else behind the same proxy isn't locked out.
      expect(await attempt("correct horse", "10.0.0.2", "192.168.1.51")).toBe(200);
      // Going around the proxy doesn't make the header believable.
      for (let i = 0; i < 5; i++) expect(await attempt("nope", "192.168.1.66", `203.0.113.${i}`)).toBe(401);
      expect(await attempt("correct horse", "192.168.1.66", "203.0.113.99")).toBe(429);
    } finally {
      await proxyApp.close();
    }
  });

  it("accepts only addresses and ranges in TRUST_PROXY", () => {
    for (const off of [undefined, "", " ", "false"]) expect(parseTrustProxy(off)).toEqual([]);
    expect(parseTrustProxy("172.18.0.5, 10.0.0.0/8,fd00::/8")).toEqual(["172.18.0.5", "10.0.0.0/8", "fd00::/8"]);
    for (const bad of ["true", "1", "nginx", "0.0.0.0/0", "::/0", "10.0.0.0/33", "10.0.0.0/", "10.0.0.0/8/8"]) {
      expect(() => parseTrustProxy(bad), bad).toThrow("TRUST_PROXY");
    }
  });
});

describe("AdminAuth failure map", () => {
  it("prunes entries idle longer than the failure window", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hadash-auth-"));
    const auth = await AdminAuth.open(dir);
    const internals = auth as unknown as { failures: Map<string, unknown> };
    const now = Date.now();
    for (let i = 0; i < 1000; i++) auth.checkPassword("nope", `key-${i}`, now);
    expect(internals.failures.size).toBe(1000);
    // Once the window passes with no further failures, stale entries are dropped.
    auth.checkPassword("nope", "probe", now + 11 * 60_000);
    expect(internals.failures.size).toBe(1);
  });

  it("caps how many addresses it remembers, dropping the one idle longest", async () => {
    const auth = await AdminAuth.open(await mkdtemp(path.join(tmpdir(), "hadash-auth-")), "correct horse");
    const { failures } = auth as unknown as { failures: Map<string, unknown> };
    const now = Date.now();
    auth.checkPassword("nope", "idle", now);
    for (let i = 0; i < 4; i++) auth.checkPassword("nope", "busy", now);
    for (let i = 0; i < MAX_FAILURE_KEYS - 2; i++) auth.checkPassword("nope", `key-${i}`, now);
    auth.checkPassword("nope", "busy", now);
    for (let i = 0; i < 100; i++) auth.checkPassword("nope", `more-${i}`, now);
    expect(failures.size).toBe(MAX_FAILURE_KEYS);
    expect(failures.has("idle")).toBe(false);
    expect(auth.checkPassword("correct horse", "busy", now)).toBe("locked");
  });
});
