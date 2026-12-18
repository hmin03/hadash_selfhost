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
    kid.entities = ["light.kids_room"];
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
