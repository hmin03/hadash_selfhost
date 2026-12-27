import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../server/src/app.js";
import { normalizeConfig } from "../server/src/config/normalize.js";
import { listMonitors, parseMonitors, UptimeKuma } from "../server/src/integrations/uptime-kuma.js";
import { SECRET_MASK, type AlertRule, type AppConfig, type UptimeKumaWatch } from "../shared/types.js";
import { evaluateUptimeAlerts, type UptimeMonitor } from "../shared/uptime.js";

const KEY = "uk1_secret";
const line = (id: number, name: string, status: number, type = "http") =>
  `monitor_status{monitor_id="${id}",monitor_name="${name}",monitor_type="${type}",monitor_url="https://x",monitor_hostname="null",monitor_port="null"} ${status}`;
const page = (...lines: string[]) => ["# HELP monitor_status Monitor Status", "# TYPE monitor_status gauge", ...lines, ""].join("\n");

const closers: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
});

/** Uptime Kuma's /metrics: basic auth with the key as the password. */
async function fakeKuma(metrics: string) {
  const kuma = { url: "", metrics, status: 200, requests: 0 };
  const server = createServer((req, res) => {
    kuma.requests++;
    const ok = req.headers.authorization === `Basic ${Buffer.from(`:${KEY}`).toString("base64")}`;
    if (req.url !== "/metrics") return res.writeHead(404).end();
    res.writeHead(ok ? kuma.status : 401).end(ok ? kuma.metrics : "");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  closers.push(() => new Promise((r) => server.close(r)));
  kuma.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return kuma;
}

const down = (id: string, name: string, type = "http"): UptimeMonitor => ({ id, name, type, status: "down" });
const rule = (watch: Partial<UptimeKumaWatch> = {}, patch: Partial<AlertRule> = {}): AlertRule => ({
  id: "k",
  name: "Servers",
  enabled: true,
  uptimeKuma: { allMonitors: true, monitors: [], alertUnreachable: true, ...watch },
  entityId: "",
  attribute: "",
  operator: "eq",
  value: "",
  message: "",
  severity: "warning",
  sound: "none",
  repeatSec: 0,
  volume: 80,
  displays: ["frame"],
  ...patch,
});
const messages = (r: AlertRule, list: UptimeMonitor[], unreachable = false) =>
  evaluateUptimeAlerts([r], "frame", { down: list, unreachable }).map((a) => a.message);

describe("parseMonitors", () => {
  it("reads every status, and names with quotes, braces and backslashes", () => {
    const text = page(
      line(1, "NAS", 0),
      line(2, 'Web \\"main\\" {eu}, C:\\\\new', 1),
      line(3, "Plex", 2),
      line(4, "Backup", 3),
      'monitor_response_time{monitor_id="1",monitor_name="NAS"} -1',
    );
    expect(parseMonitors(text).map((m) => [m.id, m.name, m.status])).toEqual([
      ["1", "NAS", "down"],
      ["2", 'Web "main" {eu}, C:\\new', "up"],
      ["3", "Plex", "pending"],
      ["4", "Backup", "maintenance"],
    ]);
  });

  it("reads version 1.x lines, which have no id", () => {
    expect(parseMonitors('monitor_status{monitor_name="NAS",monitor_type="ping"} 0')).toEqual([down("", "NAS", "ping")]);
  });
});

describe("listMonitors", () => {
  it("accepts the dashboard's address and explains failures", async () => {
    const kuma = await fakeKuma(page(line(1, "NAS", 1)));
    expect(await listMonitors(`${kuma.url}/dashboard/3`, KEY)).toHaveLength(1);
    await expect(listMonitors(kuma.url, "wrong")).rejects.toThrow("refused the API key");
    await expect(listMonitors(`${kuma.url}/other`, KEY)).rejects.toThrow("Prometheus API");
    kuma.metrics = "<html></html>";
    await expect(listMonitors(kuma.url, KEY)).rejects.toThrow("not with Uptime Kuma's metrics");
  });
});

describe("evaluateUptimeAlerts", () => {
  it("skips groups for any monitor, but not when one is picked", () => {
    const list = [down("1", "NAS"), down("9", "Servers", "group")];
    expect(messages(rule(), list)).toEqual(["NAS is down"]);
    expect(messages(rule({ allMonitors: false, monitors: [{ id: "9", name: "Servers" }] }), list)).toEqual(["Servers is down"]);
  });

  it("matches picks by id, and by name when either side has none", () => {
    const pick = (id: string, name: string) => rule({ allMonitors: false, monitors: [{ id, name }] });
    expect(messages(pick("1", "Old name"), [down("1", "NAS")])).toEqual(["NAS is down"]);
    expect(messages(pick("2", "NAS"), [down("1", "NAS")])).toEqual([]);
    expect(messages(pick("", "NAS"), [down("1", "NAS")])).toEqual(["NAS is down"]);
    expect(messages(rule({ allMonitors: false }), [down("1", "NAS")])).toEqual([]);
  });

  it("fills in the message without reading placeholders inside a monitor's name", () => {
    expect(messages(rule({}, { message: "{name}: {state}!" }), [down("1", "$& {state}")])).toEqual(["$& {state}: down!"]);
  });

  it("puts everything past three monitors in one alert", () => {
    const list = ["A", "B", "C", "D", "E", "F", "G"].map((n, i) => down(String(i + 1), n));
    expect(messages(rule(), list.slice(0, 3))).toHaveLength(3);
    expect(messages(rule(), list)).toEqual(["A is down", "B is down", "C is down", "4 more down: D, E, F…"]);
  });

  it("says when Uptime Kuma is unreachable, unless turned off", () => {
    expect(messages(rule(), [], true)).toEqual(["Uptime Kuma can't be reached"]);
    expect(messages(rule({ alertUnreachable: false }), [], true)).toEqual([]);
  });
});

describe("UptimeKuma", () => {
  it("shares one request between displays and keeps outages in the order they began", async () => {
    const kuma = await fakeKuma(page(line(1, "A", 1), line(2, "B", 0)));
    const cached = new UptimeKuma(() => ({ url: kuma.url, apiKey: KEY }));
    await Promise.all([cached.snapshot(), cached.snapshot()]);
    await cached.snapshot();
    expect(kuma.requests).toBe(1);

    const fresh = new UptimeKuma(() => ({ url: kuma.url, apiKey: KEY }), undefined, { maxAgeMs: 0 });
    await fresh.snapshot();
    kuma.metrics = page(line(1, "A", 0), line(2, "B", 0));
    expect((await fresh.snapshot()).down.map((m) => m.name)).toEqual(["B", "A"]);
  });

  it("keeps the last known outages while Uptime Kuma fails, and reports it only after the grace period", async () => {
    const kuma = await fakeKuma(page(line(1, "NAS", 0)));
    const logged: string[] = [];
    const make = (graceMs: number) =>
      new UptimeKuma(() => ({ url: kuma.url, apiKey: KEY }), (m) => logged.push(m), { maxAgeMs: 0, graceMs });
    const patient = make(60_000);
    const strict = make(0);
    await Promise.all([patient.snapshot(), strict.snapshot()]);
    kuma.status = 500;
    expect(await patient.snapshot()).toMatchObject({ down: [{ name: "NAS" }], unreachable: false });
    expect(await strict.snapshot()).toMatchObject({ down: [{ name: "NAS" }], unreachable: true });
    await strict.snapshot();
    expect(logged).toHaveLength(2); // once each, not on every check
    kuma.status = 200;
    kuma.metrics = page(line(1, "NAS", 1));
    expect(await strict.snapshot()).toEqual({ down: [], unreachable: false });
  });
});

describe("config and API", () => {
  it("keeps Home Assistant rules as they were and drops entities from Uptime Kuma rules", () => {
    const { uptimeKuma: _, ...old } = rule({}, { id: "old", entityId: "sensor.x" });
    const cfg = normalizeConfig({ version: 2, alertRules: [old, rule({}, { entityId: "lock.front_door" })], displays: [{ id: "frame", kind: "frame" }] });
    expect(cfg.alertRules[0]).toMatchObject({ uptimeKuma: null, entityId: "sensor.x" });
    expect(cfg.alertRules[1]).toMatchObject({ uptimeKuma: { allMonitors: true }, entityId: "" });
  });

  it("serves a display's alerts without the key or other monitors", async () => {
    const kuma = await fakeKuma(page(line(1, "NAS", 0), line(2, "Secret box", 1)));
    const app = await buildApp({
      dataDir: await mkdtemp(path.join(tmpdir(), "hadash-kuma-")),
      adminPassword: "correct horse",
      uptimeKuma: { maxAgeMs: 0 },
    });
    closers.push(() => app.close());
    const login = await app.inject({ method: "POST", url: "/api/admin/login", payload: { password: "correct horse" } });
    const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
    const admin = (method: "GET" | "PUT" | "POST", url: string, payload?: object) => app.inject({ method, url, payload, headers: { cookie } });

    const cfg = (await admin("GET", "/api/admin/config")).json<AppConfig>();
    cfg.connections.uptimeKuma = { url: kuma.url, apiKey: KEY };
    cfg.alertRules = [rule()];
    const saved = await admin("PUT", "/api/admin/config", cfg);
    expect(saved.json().connections.uptimeKuma.apiKey).toBe(SECRET_MASK);
    // Saving again with the mask keeps the key.
    await admin("PUT", "/api/admin/config", saved.json());

    const body = { url: kuma.url, token: SECRET_MASK };
    expect((await admin("POST", "/api/admin/test/uptimekuma", body)).json().message).toBe("Connected. 2 monitors, 1 down.");
    expect((await admin("POST", "/api/admin/uptimekuma/monitors", body)).json()).toHaveLength(2);
    expect((await app.inject({ method: "POST", url: "/api/admin/uptimekuma/monitors", payload: body })).statusCode).toBe(401);

    const alerts = await app.inject("/api/displays/frame/uptime-alerts");
    expect(alerts.json()).toMatchObject([{ message: "NAS is down", severity: "warning" }]);
    expect(alerts.body).not.toContain("Secret box");
    expect((await app.inject("/api/displays/frame")).body).not.toContain(KEY);
    expect((await app.inject("/api/displays/kidS/uptime-alerts")).json()).toEqual([]);
    expect((await app.inject("/api/displays/nope/uptime-alerts")).statusCode).toBe(404);
  });
});
