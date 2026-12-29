import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../server/src/app.js";
import { normalizeConfig } from "../server/src/config/normalize.js";
import { eventsNeedingTravel, formatDrive, isDrivable, trafficLevel, travelKey } from "../shared/travel.js";
import { SECRET_MASK, type AppConfig, type TravelConnection } from "../shared/types.js";
import { startFakeHa } from "./fake-ha.js";

const MIN = 60_000;
const at = (min: number, now = Date.now()) => new Date(now + min * MIN).toISOString();

describe("which events need a drive time", () => {
  const now = Date.parse("2026-12-29T16:00:00Z");
  const ev = (summary: string, min: number, location = "1 Main St") => ({ summary, start: at(min, now), location });
  const titles = (events: Record<string, string>[], filters = {}) =>
    eventsNeedingTravel({ "calendar.a": { events } }, now, filters).map((e) => e.key.split("|")[0]);

  it("covers the 2 hours before an event until it starts", () => {
    expect(titles([ev("started", -1), ev("now", 0), ev("soon", 1), ev("edge", 120), ev("later", 121)])).toEqual(["soon", "edge"]);
  });

  it("skips all-day events, missing locations, video calls and hidden events", () => {
    const events = [
      { summary: "all day", start: "2026-12-29", location: "1 Main St" },
      ev("nowhere", 30, " "),
      ev("call", 30, "https://meet.google.com/abc"),
      ev("secret", 30),
      ev("dentist", 30),
    ];
    expect(titles(events, { "calendar.a": { allow: [], block: ["secret"] } })).toEqual(["dentist"]);
  });

  it("lists an event on two calendars once", () => {
    const events = [ev("game", 30)];
    expect(eventsNeedingTravel({ "calendar.a": { events }, "calendar.b": { events } }, now)).toHaveLength(1);
  });

  it("tells places from meeting links", () => {
    expect(["Zoom", "Microsoft Teams Meeting", "www.x.com"].some(isDrivable)).toBe(false);
    expect(["Zoom Trampoline Park", "Gym"].every(isDrivable)).toBe(true);
  });

  it("grades traffic by how much longer the drive is", () => {
    expect([trafficLevel(21, 20), trafficLevel(24, 20), trafficLevel(28, 20), trafficLevel(6, 4), trafficLevel(20, null)]).toEqual([
      "light", "moderate", "heavy", "light", null,
    ]);
  });

  it("formats minutes", () => {
    expect([5, 60, 75].map(formatDrive)).toEqual(["5 min", "1 hr", "1 hr 15 min"]);
  });
});

it("keeps drive times only for the display's own calendars, off by default", () => {
  const c = normalizeConfig({
    displays: [{ id: "a", kind: "parent", calendars: ["calendar.a"], calendarTravel: ["calendar.a", "calendar.b"] }, { id: "b", kind: "parent", calendars: ["calendar.a"] }],
    connections: { travel: { provider: "bing" } },
  });
  expect(c.displays.map((d) => d.calendarTravel)).toEqual([["calendar.a"], []]);
  expect(c.connections.travel).toEqual({ provider: "waze", googleApiKey: "", wazeRegion: "us" });
});

describe("travel times API", () => {
  const KEY = "google-secret-key";
  let app: FastifyInstance;
  let ha: Awaited<ReturnType<typeof startFakeHa>>;
  let google: Server;
  let googleRequests: { key: unknown; body: Record<string, unknown> }[];
  let googleAnswer: { status: number; body: unknown };
  let cookie: string;

  const admin = async (method: "GET" | "PUT" | "POST", url: string, payload?: object) => {
    const r = await app.inject({ method, url, payload, headers: { cookie } });
    return { status: r.statusCode, body: r.json() };
  };
  const times = async (id = "parentS") => (await app.inject(`/api/displays/${id}/travel-times`)).json();
  const configure = async (travel: Partial<TravelConnection>, calendarTravel = ["calendar.family"]) => {
    const cfg = (await admin("GET", "/api/admin/config")).body as AppConfig;
    cfg.connections.ha = { url: ha.url, token: "t" };
    Object.assign(cfg.connections.travel, travel);
    for (const d of cfg.displays.filter((d) => d.kind === "parent")) Object.assign(d, { calendars: ["calendar.family"], calendarTravel });
    return admin("PUT", "/api/admin/config", cfg);
  };
  const wazeCalls = () => ha.received.filter((m) => m.domain === "waze_travel_time");

  beforeEach(async () => {
    ha = await startFakeHa("t");
    googleRequests = [];
    googleAnswer = { status: 200, body: { routes: [{ duration: "1534s", staticDuration: "900s" }] } };
    google = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      googleRequests.push({ key: req.headers["x-goog-api-key"], body: JSON.parse(body) });
      res.writeHead(googleAnswer.status, { "content-type": "application/json" }).end(JSON.stringify(googleAnswer.body));
    });
    await new Promise<void>((r) => google.listen(0, "127.0.0.1", r));
    app = await buildApp({
      dataDir: await mkdtemp(path.join(tmpdir(), "hadash-travel-")),
      travelTimes: { googleBaseUrl: `http://127.0.0.1:${(google.address() as AddressInfo).port}`, displayMaxAgeMs: 0 },
    });
    const setup = await app.inject({ method: "POST", url: "/api/admin/setup", payload: { password: "correct horse" } });
    cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
  });
  afterEach(async () => {
    await app.close();
    await ha.close();
    google.close();
  });

  it("gets Waze times through Home Assistant and shares them between displays", async () => {
    const start = at(90);
    ha.fake.calendarEvents = { "calendar.family": { events: [{ summary: "Dentist", start, location: "1 Main St" }] } };
    ha.fake.wazeRoutes = [{ name: "I-35", duration: 31.2 }, { name: "Main St", duration: 24.6 }];
    ha.fake.wazeUsual = [{ name: "I-35", duration: 10 }, { name: "Main St", duration: 20 }];
    await configure({});
    const expected = [{ key: travelKey("Dentist", Date.parse(start)), minutes: 25, traffic: "moderate", provider: "waze" }];
    expect(await times("parentS")).toEqual(expected);
    expect(await times("parentH")).toEqual(expected);
    expect(wazeCalls()).toHaveLength(2); // current and usual times
    expect(wazeCalls()[0]!.service_data).toMatchObject({ origin: "30, -97", destination: "1 Main St", region: "us", realtime: true });
  });

  it("gets Google times with the key kept on the server", async () => {
    ha.fake.calendarEvents = { "calendar.family": { events: [{ summary: "Dentist", start: at(90), location: "1 Main St" }] } };
    const saved = await configure({ provider: "google", googleApiKey: KEY });
    expect(saved.body.connections.travel.googleApiKey).toBe(SECRET_MASK);
    await configure({}); // saving the masked key again keeps it
    expect(await times()).toMatchObject([{ minutes: 26, traffic: "heavy", provider: "google" }]);
    expect(googleRequests).toHaveLength(1);
    expect(googleRequests[0]).toMatchObject({ key: KEY, body: { destination: { address: "1 Main St" }, travelMode: "DRIVE" } });
    expect((await app.inject("/api/displays/parentS")).body).not.toContain(KEY);
  });

  it("asks nobody more than 2 hours ahead, or when no calendar has it on", async () => {
    ha.fake.wazeRoutes = [{ duration: 20 }];
    ha.fake.calendarEvents = { "calendar.family": { events: [{ summary: "Dentist", start: at(125), location: "1 Main St" }] } };
    await configure({});
    expect(await times()).toEqual([]);
    ha.fake.calendarEvents = { "calendar.family": { events: [{ summary: "Dentist", start: at(60), location: "1 Main St" }] } };
    await configure({}, []);
    expect(await times()).toEqual([]);
    expect(wazeCalls()).toHaveLength(0);
  });

  it("leaves out failed lookups, without retrying each minute, and far-off matches", async () => {
    ha.fake.calendarEvents = { "calendar.family": { events: [{ summary: "Dentist", start: at(60), location: "Gym" }] } };
    googleAnswer = { status: 403, body: { error: { message: "Routes API has not been used" } } };
    await configure({ provider: "google", googleApiKey: KEY });
    expect(await times()).toEqual([]);
    expect(await times()).toEqual([]);
    expect(googleRequests).toHaveLength(1);
    googleAnswer = { status: 200, body: { routes: [{ duration: "50000s" }] } };
    await configure({});
    expect(await times()).toEqual([]);
    expect(googleRequests).toHaveLength(2);
  });

  it("tests a drive from the admin page and says what is wrong", async () => {
    await configure({});
    const travel = { provider: "waze", googleApiKey: "", wazeRegion: "us" };
    const test = (body: object) => admin("POST", "/api/admin/test/travel", body);
    expect((await test({ travel, address: "1 Main St" })).body.message).toMatch(/Add the Waze Travel Time integration/);
    ha.fake.wazeRoutes = [{ duration: 20 }];
    expect((await test({ travel, address: "1 Main St" })).body).toEqual({ ok: true, message: "20 min from home, says Waze" });
    expect((await test({ travel, address: " " })).status).toBe(400);
    googleAnswer = { status: 400, body: { error: { message: "API key not valid" } } };
    expect((await test({ travel: { ...travel, provider: "google", googleApiKey: "x" }, address: "a" })).body.message).toBe("Google Maps: API key not valid");
    cookie = "";
    expect((await test({ travel, address: "1 Main St" })).status).toBe(401);
  });
});
