import { existsSync } from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { filterTasksByDue } from "../../shared/tasks.js";
import { evaluateUptimeAlerts } from "../../shared/uptime.js";
import { displayEntityAllowlist, displayWatchList, SECRET_MASK } from "../../shared/types.js";
import { AdminAuth, readCookie, SESSION_COOKIE } from "./auth.js";
import { normalizeConfig, normalizeUrl, DISPLAY_ID_RE } from "./config/normalize.js";
import { ConfigStore } from "./config/store.js";
import { fetchCatalog, haCommands, HaError } from "./ha/client.js";
import { relayToHa } from "./ha/proxy.js";
import { CARTO_BASE_URL, CartoTiles, parseTile } from "./integrations/carto.js";
import { listGo2rtcStreams } from "./integrations/go2rtc.js";
import { go2rtcWsUrl, relayToGo2rtc } from "./integrations/go2rtc-proxy.js";
import {
  fetchImage,
  fetchPlayerArt,
  ImageRegistry,
  MaError,
  MusicAssistant,
  NotMusicAssistantError,
  parsePlayerCommand,
  testMusicAssistant,
} from "./integrations/music-assistant.js";
import { isMaPlayerId, isMediaKind, LIBRARY_KINDS } from "../../shared/media.js";
import { listProjectsTasks, listVikunjaProjects, setTaskDone } from "./integrations/vikunja.js";
import { listMonitors, UptimeKuma, type UptimeKumaOptions } from "./integrations/uptime-kuma.js";
import { TravelTimes, type TravelTimeOptions } from "./integrations/travel-time.js";
import { formatDrive, TRAVEL_PROVIDER_NAME } from "../../shared/travel.js";
import { LogFiles } from "./log-files.js";
import { isLogLevel, LogBuffer, loadLogSettings, normalizeLogFileSettings, saveLogSettings } from "./logs.js";
import type { LogLevel } from "../../shared/logs.js";

export interface AppOptions {
  dataDir: string;
  /** Built frontend (vite output). Skipped when missing, e.g. in tests. */
  webDir?: string;
  adminPassword?: string;
  /** Set the Secure flag on the session cookie (when served over HTTPS). */
  secureCookies?: boolean;
  /** Echo log lines to stdout. They are kept for the admin Logging tab either way. */
  logger?: boolean;
  /** Log level to start with when none has been saved from the admin page. */
  logLevel?: LogLevel;
  /** CARTO basemaps host. Tests point it at a fake server. */
  cartoBaseUrl?: string;
  /**
   * Addresses of reverse proxies whose X-Forwarded-For is believed. None by
   * default: anyone else could use the header to pose as another client.
   */
  trustProxy?: string[];
  /** Uptime Kuma check timing. Tests shorten it. */
  uptimeKuma?: UptimeKumaOptions;
  /** Drive time lookups. Tests shorten the timing and use a fake Google. */
  travelTimes?: TravelTimeOptions;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const logs = new LogBuffer(2000, opts.logger ?? false);
  const logSettings = await loadLogSettings(opts.dataDir, opts.logLevel ?? "info");
  const logFiles = new LogFiles(path.join(opts.dataDir, "logs"), logSettings.files);
  logs.sink = (line) => logFiles.write(line);
  const app = Fastify({ logger: { level: logSettings.level, stream: logs }, trustProxy: opts.trustProxy?.length ? opts.trustProxy : false, bodyLimit: 1024 * 1024 });
  app.addHook("onClose", async () => logFiles.close());
  const store = await ConfigStore.open(opts.dataDir);
  const auth = await AdminAuth.open(opts.dataDir, opts.adminPassword);

  await app.register(fastifyWebsocket);

  // ---- Displays (no login; LAN devices) ----------------------------------

  app.get("/api/displays", async () =>
    store.get().displays.map((d) => ({ id: d.id, name: d.name, kind: d.kind })),
  );

  app.get<{ Params: { id: string } }>("/api/displays/:id", async (req, reply) => {
    const pub = store.publicDisplay(req.params.id);
    if (!pub) return reply.code(404).send({ error: "Unknown display" });
    return pub;
  });

  // Tasks for a display's Vikunja projects. Only those projects are reachable.
  const taskContext = (id: string) => {
    const cfg = store.get();
    const display = cfg.displays.find((d) => d.id === id);
    const { url } = cfg.connections.vikunja;
    const token = display?.vikunjaToken ?? "";
    if (!display || display.vikunjaProjectIds.length === 0 || !url || !token) return null;
    return { url, token, projectIds: display.vikunjaProjectIds, display };
  };

  const vikunjaError = (reply: FastifyReply, err: unknown) => {
    reply.log.warn({ err }, `Vikunja request failed: ${(err as Error).message}`);
    const status = (err as { status?: number }).status;
    return reply.code(status === 403 || status === 404 ? status : 502).send({ error: (err as Error).message });
  };

  app.get<{ Params: { id: string } }>("/api/displays/:id/tasks", async (req, reply) => {
    const ctx = taskContext(req.params.id);
    if (!ctx) return reply.code(404).send({ error: "No task list configured for this display" });
    try {
      const tasks = await listProjectsTasks(ctx.url, ctx.token, ctx.projectIds);
      return filterTasksByDue(tasks, new Date(), ctx.display.taskDays, ctx.display.showUndatedTasks);
    } catch (err) {
      return vikunjaError(reply, err);
    }
  });

  app.post<{ Params: { id: string; taskId: string }; Body: { done?: unknown } }>(
    "/api/displays/:id/tasks/:taskId",
    async (req, reply) => {
      const ctx = taskContext(req.params.id);
      if (!ctx) return reply.code(404).send({ error: "No task list configured for this display" });
      const taskId = Number(req.params.taskId);
      if (!Number.isInteger(taskId) || taskId <= 0 || typeof req.body?.done !== "boolean") {
        return reply.code(400).send({ error: "Expected a task id and { done: boolean }" });
      }
      try {
        return await setTaskDone(ctx.url, ctx.token, ctx.projectIds, taskId, req.body.done);
      } catch (err) {
        return vikunjaError(reply, err);
      }
    },
  );

  // Uptime Kuma alerts showing on a display. They are worked out here, so the
  // API key and the full monitor list stay on the server.
  const uptimeKuma = new UptimeKuma(() => store.get().connections.uptimeKuma, (m) => app.log.warn(m), opts.uptimeKuma);
  let kumaKey = JSON.stringify(store.get().connections.uptimeKuma);
  store.onChange((c) => {
    const next = JSON.stringify(c.connections.uptimeKuma);
    if (next !== kumaKey) uptimeKuma.reset();
    kumaKey = next;
  });

  app.get<{ Params: { id: string } }>("/api/displays/:id/uptime-alerts", async (req, reply) => {
    const { id } = req.params;
    if (!store.publicDisplay(id)) return reply.code(404).send({ error: "Unknown display" });
    if (!store.get().alertRules.some((r) => r.uptimeKuma && r.enabled && r.displays.includes(id))) return [];
    const snapshot = await uptimeKuma.snapshot();
    return evaluateUptimeAlerts(store.get().alertRules, id, snapshot);
  });

  // Drive times to a display's events that start soon. The events, the home
  // location and the Google key are all read here, never taken from the display.
  const travelTimes = new TravelTimes(() => store.get(), (m) => app.log.warn(m), opts.travelTimes);
  store.onChange(() => travelTimes.reset());

  app.get<{ Params: { id: string } }>("/api/displays/:id/travel-times", async (req, reply) => {
    const display = store.get().displays.find((d) => d.id === req.params.id);
    if (!display) return reply.code(404).send({ error: "Unknown display" });
    try {
      return await travelTimes.forDisplay(display);
    } catch (err) {
      reply.log.warn(`Drive times failed: ${(err as Error).message}`);
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  // Doorbell camera for a display, from Frigate's go2rtc. The stream name is
  // taken from config so a tablet can't open other cameras.
  const doorbellStream = (id: string) => {
    const cfg = store.get();
    const display = cfg.displays.find((d) => d.id === id);
    const url = cfg.connections.go2rtc.url;
    if (!display || !(display.doorbell.enabled || display.doorbell.persistent) || !display.doorbell.stream || !url) return null;
    return { url, stream: display.doorbell.stream };
  };

  app.get<{ Querystring: { display?: string } }>("/api/go2rtc/ws", { websocket: true }, (socket, req) => {
    const target = doorbellStream(req.query.display ?? "");
    if (!target) {
      socket.close(4004, "no doorbell stream");
      return;
    }
    relayToGo2rtc(socket, go2rtcWsUrl(target.url, target.stream), (m) => app.log.info(m));
  });

  // MJPEG passthrough: go2rtc relays an MJPEG camera as-is (and can
  // transcode other sources). The response is streamed until the tablet
  // disconnects.
  app.get<{ Params: { id: string } }>("/api/displays/:id/doorbell.mjpeg", async (req, reply) => {
    const target = doorbellStream(req.params.id);
    if (!target) return reply.code(404).send({ error: "No doorbell stream for this display" });
    const abort = new AbortController();
    req.raw.on("close", () => abort.abort());
    const connectTimer = setTimeout(() => abort.abort(), 10_000);
    try {
      const res = await fetch(`${target.url}/api/stream.mjpeg?src=${encodeURIComponent(target.stream)}`, {
        signal: abort.signal,
      });
      clearTimeout(connectTimer);
      if (!res.ok || !res.body) return reply.code(502).send({ error: `go2rtc returned HTTP ${res.status}` });
      const { Readable } = await import("node:stream");
      const body = Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
      body.on("error", () => {});
      return reply
        .header("Content-Type", res.headers.get("content-type") ?? "multipart/x-mixed-replace")
        .header("Cache-Control", "no-store")
        .send(body);
    } catch (err) {
      clearTimeout(connectTimer);
      if (abort.signal.aborted && req.raw.destroyed) return reply;
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get<{ Params: { id: string } }>("/api/displays/:id/doorbell.jpg", async (req, reply) => {
    const target = doorbellStream(req.params.id);
    if (!target) return reply.code(404).send({ error: "No doorbell stream for this display" });
    try {
      const res = await fetch(`${target.url}/api/frame.jpeg?src=${encodeURIComponent(target.stream)}`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return reply.code(502).send({ error: `go2rtc returned HTTP ${res.status}` });
      return reply
        .header("Content-Type", "image/jpeg")
        .header("Cache-Control", "no-store")
        .send(Buffer.from(await res.arrayBuffer()));
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  // Media players. Music Assistant players ("ma:<player id>" room controls)
  // come straight from Music Assistant with the display's own token: live
  // state, library, search, queue and controls. Home Assistant media players
  // only need cover art from here. Only players configured for the display
  // can be named.
  const mediaPlayer = (id: string, entity: unknown) => {
    const display = store.get().displays.find((d) => d.id === id);
    if (!display || typeof entity !== "string" || !(entity.startsWith("media_player.") || isMaPlayerId(entity))) return null;
    return display.entities.includes(entity) ? entity : null;
  };
  const images = new ImageRegistry((key) => `/api/media/image/${key}`);
  const maUrl = () => store.get().connections.musicAssistant.url;
  const musicByDisplay = new Map<string, MusicAssistant>();
  const music = (displayId: string) => {
    let m = musicByDisplay.get(displayId);
    if (!m) {
      m = new MusicAssistant(
        () => ({ url: maUrl(), token: store.get().displays.find((d) => d.id === displayId)?.musicAssistantToken ?? "" }),
        images,
        (msg) => app.log.info({ display: displayId }, msg),
      );
      musicByDisplay.set(displayId, m);
    }
    return m;
  };
  // A removed display's connection closes. A changed URL or token drops the
  // connection, and it reconnects with the new one (right away for live state).
  let maKeys = new Map(store.get().displays.map((d) => [d.id, `${store.get().connections.musicAssistant.url}\n${d.musicAssistantToken}`]));
  store.onChange((c) => {
    const next = new Map(c.displays.map((d) => [d.id, `${c.connections.musicAssistant.url}\n${d.musicAssistantToken}`]));
    for (const [id, m] of musicByDisplay) {
      if (!next.has(id)) {
        m.client.close();
        musicByDisplay.delete(id);
      } else if (next.get(id) !== maKeys.get(id)) {
        m.client.close();
      }
    }
    maKeys = next;
  });
  const mediaStreams = new Set<() => void>();
  app.addHook("onClose", async () => {
    for (const stop of [...mediaStreams]) stop();
    for (const m of musicByDisplay.values()) m.client.close();
  });

  const mediaError = (reply: FastifyReply, err: unknown) => {
    reply.log.warn({ err }, `Media request failed: ${(err as Error).message}`);
    if (err instanceof NotMusicAssistantError) return reply.code(409).send({ error: err.message, code: "not_music_assistant" });
    if (err instanceof MaError && err.code === "not_configured") return reply.code(409).send({ error: err.message, code: "not_configured" });
    if (err instanceof MaError && err.code === "auth_invalid") return reply.code(502).send({ error: err.message, code: "auth_invalid" });
    if (err instanceof HaError && err.code === "not_configured") return reply.code(409).send({ error: err.message });
    return reply.code(502).send({ error: (err as Error).message });
  };
  const unknownPlayer = (reply: FastifyReply) => reply.code(404).send({ error: "That media player is not configured for this display" });

  type MediaQuery = { entity?: string; type?: string; favorite?: string; q?: string; offset?: string };

  // Live state of the display's Music Assistant players, as server-sent events.
  app.get<{ Params: { id: string } }>("/api/displays/:id/media/players", (req, reply) => {
    const displayId = req.params.id;
    const display = store.get().displays.find((d) => d.id === displayId);
    if (!display) return reply.code(404).send({ error: "Unknown display" });
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(": connected\n\n");
    const ids = () => store.get().displays.find((d) => d.id === displayId)?.entities.filter(isMaPlayerId) ?? [];
    const m = music(displayId);
    const send = () => res.write(`data: ${JSON.stringify(m.states(ids()))}\n\n`);
    const unsubscribe = ids().length && m.client.configured() ? m.subscribe(send) : () => {};
    if (!ids().length || !m.client.configured()) send();
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    const stop = () => {
      clearInterval(ping);
      unsubscribe();
      mediaStreams.delete(stop);
      res.end();
    };
    mediaStreams.add(stop);
    req.raw.on("close", stop);
  });

  app.get<{ Params: { id: string }; Querystring: MediaQuery }>("/api/displays/:id/media/library", async (req, reply) => {
    const entity = mediaPlayer(req.params.id, req.query.entity);
    if (!entity) return unknownPlayer(reply);
    const kind = req.query.type;
    if (!isMediaKind(kind) || !LIBRARY_KINDS.includes(kind)) return reply.code(400).send({ error: "Unknown media type" });
    try {
      return await music(req.params.id).library(entity, kind, {
        favorite: req.query.favorite === "1",
        search: req.query.q,
        offset: Number(req.query.offset) || 0,
      });
    } catch (err) {
      return mediaError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: MediaQuery }>("/api/displays/:id/media/search", async (req, reply) => {
    const entity = mediaPlayer(req.params.id, req.query.entity);
    if (!entity) return unknownPlayer(reply);
    const q = (req.query.q ?? "").trim().slice(0, 200);
    if (!q) return reply.code(400).send({ error: "Nothing to search for" });
    try {
      return await music(req.params.id).search(entity, q);
    } catch (err) {
      return mediaError(reply, err);
    }
  });

  app.get<{ Params: { id: string }; Querystring: MediaQuery }>("/api/displays/:id/media/queue", async (req, reply) => {
    const entity = mediaPlayer(req.params.id, req.query.entity);
    if (!entity) return unknownPlayer(reply);
    try {
      return await music(req.params.id).queue(entity);
    } catch (err) {
      return mediaError(reply, err);
    }
  });

  // Playback, volume, queue and play commands for a Music Assistant player.
  app.post<{ Params: { id: string }; Body: Record<string, unknown> }>("/api/displays/:id/media/command", async (req, reply) => {
    const entity = mediaPlayer(req.params.id, req.body?.entity);
    if (!entity) return unknownPlayer(reply);
    const cmd = parsePlayerCommand(req.body);
    if (!cmd) return reply.code(400).send({ error: "Unknown media command" });
    try {
      await music(req.params.id).run(entity, cmd);
      return { ok: true };
    } catch (err) {
      return mediaError(reply, err);
    }
  });

  // The playing item's cover art, from Home Assistant. The display adds the
  // picture's URL as a cache key, so the art can be cached until the track changes.
  app.get<{ Params: { id: string }; Querystring: MediaQuery }>("/api/displays/:id/media/art", async (req, reply) => {
    const entity = mediaPlayer(req.params.id, req.query.entity);
    if (!entity) return unknownPlayer(reply);
    try {
      const art = await fetchPlayerArt(store.get().connections.ha, entity);
      if (!art) return reply.code(404).send({ error: "No cover art" });
      return reply.header("Content-Type", art.type).header("Cache-Control", "private, max-age=3600").send(art.body);
    } catch (err) {
      return mediaError(reply, err);
    }
  });

  // Library, search and queue images. Keys are handed out in those responses,
  // so this only fetches images Music Assistant pointed us at.
  app.get<{ Params: { key: string } }>("/api/media/image/:key", async (req, reply) => {
    const src = images.get(req.params.key);
    if (!src) return reply.code(404).send({ error: "Unknown image" });
    try {
      const img = await fetchImage(src);
      if (!img) return reply.code(404).send({ error: "No image" });
      return reply.header("Content-Type", img.type).header("Cache-Control", "public, max-age=86400").send(img.body);
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  app.get<{ Querystring: { display?: string } }>(
    "/api/ha/ws",
    { websocket: true },
    (socket, req) => {
      const displayId = req.query.display ?? "";
      if (!store.publicDisplay(displayId)) {
        socket.send(JSON.stringify({ type: "auth_invalid", message: "Unknown display" }));
        socket.close(4004, "unknown display");
        return;
      }
      const { ha } = store.get().connections;
      const watchList = () => {
        const cfg = store.get();
        const display = cfg.displays.find((d) => d.id === displayId);
        return display ? displayWatchList(display, cfg.alertRules) : null;
      };
      // The entity subscription is fixed when it starts. When an admin edit
      // changes which entities this display uses, drop the socket: the
      // dashboard reconnects within a second and subscribes to the new list.
      let watched = JSON.stringify(watchList());
      const stopWatching = store.onChange(() => {
        const next = JSON.stringify(watchList());
        if (next === watched) return;
        watched = next;
        socket.close(4005, "display entities changed");
      });
      socket.on("close", stopWatching);
      relayToHa(socket, {
        haUrl: ha.url,
        token: ha.token,
        allowlist: () => {
          const cfg = store.get();
          const display = cfg.displays.find((d) => d.id === displayId);
          return display ? displayEntityAllowlist(display, cfg.alertRules) : null;
        },
        watchList,
        log: (m) => app.log.info({ display: displayId }, m),
      });
    },
  );

  // Base map tiles for the radar, fetched with the saved CARTO key so the key
  // never reaches the displays.
  const carto = new CartoTiles(opts.cartoBaseUrl ?? CARTO_BASE_URL);
  let cartoKey = store.get().connections.carto.apiKey;
  store.onChange((c) => {
    if (c.connections.carto.apiKey !== cartoKey) carto.clear();
    cartoKey = c.connections.carto.apiKey;
  });

  app.get<{ Params: { z: string; x: string; file: string } }>("/api/tiles/carto/:z/:x/:file", async (req, reply) => {
    const tile = parseTile(req.params.z, req.params.x, req.params.file);
    if (!tile) return reply.code(400).send({ error: "Bad tile" });
    const { apiKey } = store.get().connections.carto;
    if (!apiKey) return reply.code(404).send({ error: "No CARTO API key saved" });
    try {
      const t = await carto.get(tile, apiKey);
      return reply.header("Content-Type", t.type).header("Cache-Control", "public, max-age=86400").send(t.body);
    } catch (err) {
      return reply.code(502).send({ error: (err as Error).message });
    }
  });

  // ---- Admin ---------------------------------------------------------------

  const logStreams = new Set<() => void>();
  app.addHook("onClose", async () => {
    for (const stop of [...logStreams]) stop();
  });

  const isAdmin = (req: FastifyRequest) =>
    auth.verifySession(readCookie(req.headers.cookie, SESSION_COOKIE));

  const setSessionCookie = (reply: FastifyReply, value: string, maxAge: number) => {
    const parts = [
      `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Strict",
      `Max-Age=${maxAge}`,
    ];
    if (opts.secureCookies) parts.push("Secure");
    reply.header("Set-Cookie", parts.join("; "));
  };

  // Reject cross-site writes. Browsers send Origin on POST/PUT/DELETE.
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/api/admin/") || req.method === "GET") return;
    const origin = req.headers.origin;
    if (origin) {
      let host = "";
      try {
        host = new URL(origin).host;
      } catch {
        /* invalid origin */
      }
      if (host !== req.headers.host) return reply.code(403).send({ error: "Cross-site request refused" });
    }
  });

  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!isAdmin(req)) return reply.code(401).send({ error: "Login required" });
  };

  app.get("/api/admin/status", async (req) => ({
    needsSetup: auth.needsSetup(),
    passwordFromEnv: auth.passwordFromEnv(),
    loggedIn: isAdmin(req),
  }));

  app.post<{ Body: { password?: unknown } }>("/api/admin/setup", async (req, reply) => {
    if (!auth.needsSetup()) return reply.code(409).send({ error: "A password is already set" });
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    try {
      await auth.setPassword(password);
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
    setSessionCookie(reply, auth.createSession(), auth.sessionMaxAgeSec());
    return { ok: true };
  });

  app.post<{ Body: { password?: unknown } }>("/api/admin/login", async (req, reply) => {
    if (auth.needsSetup()) return reply.code(409).send({ error: "Set a password first" });
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const result = auth.checkPassword(password, req.ip);
    if (result === "locked") return reply.code(429).send({ error: "Too many attempts. Try again in a minute." });
    if (result === "bad") return reply.code(401).send({ error: "Wrong password" });
    setSessionCookie(reply, auth.createSession(), auth.sessionMaxAgeSec());
    return { ok: true };
  });

  app.post("/api/admin/logout", async (_req, reply) => {
    setSessionCookie(reply, "", 0);
    return { ok: true };
  });

  app.register(async (admin) => {
    admin.addHook("preHandler", requireAdmin);

    admin.get("/api/admin/config", async () => store.masked());

    admin.put("/api/admin/config", async (req) => {
      await store.update(req.body);
      req.log.info("Config saved from the admin page");
      return store.masked();
    });

    /** Resolve a token from the form: the mask means "use the saved one". */
    const resolveToken = (given: unknown, saved: string) =>
      given === SECRET_MASK ? saved : typeof given === "string" ? given.trim() : "";

    admin.post<{ Body: { url?: unknown; token?: unknown } }>("/api/admin/test/ha", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const token = resolveToken(req.body?.token, store.get().connections.ha.token);
      try {
        const { haVersion, results } = await haCommands<[{ location_name?: string }]>(url, token, [
          { type: "get_config" },
        ]);
        return { ok: true, message: `Connected to ${results[0]?.location_name ?? "Home Assistant"} (HA ${haVersion})` };
      } catch (err) {
        req.log.warn(`Home Assistant connection test failed: ${(err as Error).message}`);
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    // A display's Vikunja token, as typed on the admin page or as saved.
    const vikunjaToken = (given: unknown, displayId: unknown) =>
      resolveToken(given, store.get().displays.find((d) => d.id === displayId)?.vikunjaToken ?? "");

    // Test a display's Vikunja token against the Vikunja URL.
    admin.post<{ Body: { url?: unknown; token?: unknown; displayId?: unknown } }>("/api/admin/test/vikunja", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const token = vikunjaToken(req.body?.token, req.body?.displayId);
      if (!url || !token) return reply.code(400).send({ ok: false, message: "Enter the Vikunja URL and this display's token" });
      try {
        const projects = await listVikunjaProjects(url, token);
        return { ok: true, message: `Connected. ${projects.length} projects found.` };
      } catch (err) {
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    // Uptime Kuma's monitors, for the alert rule picker and the connection test.
    const kumaMonitors = (body: { url?: unknown; token?: unknown } | undefined) =>
      listMonitors(normalizeUrl(body?.url), resolveToken(body?.token, store.get().connections.uptimeKuma.apiKey));

    admin.post<{ Body: { url?: unknown; token?: unknown } }>("/api/admin/test/uptimekuma", async (req, reply) => {
      try {
        const monitors = await kumaMonitors(req.body);
        const down = monitors.filter((m) => m.status === "down").length;
        return { ok: true, message: `Connected. ${monitors.length} monitors, ${down} down.` };
      } catch (err) {
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    admin.post<{ Body: { url?: unknown; token?: unknown } }>("/api/admin/uptimekuma/monitors", async (req, reply) => {
      try {
        return await kumaMonitors(req.body);
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    });

    // Look up one drive from home, with the settings as they are on the form.
    admin.post<{ Body: { travel?: unknown; address?: unknown } }>("/api/admin/test/travel", async (req, reply) => {
      const { travel } = normalizeConfig({ connections: { travel: req.body?.travel } }).connections;
      travel.googleApiKey = resolveToken(travel.googleApiKey, store.get().connections.travel.googleApiKey);
      const address = typeof req.body?.address === "string" ? req.body.address.trim().slice(0, 300) : "";
      if (!address) return reply.code(400).send({ ok: false, message: "Enter an address to test with" });
      try {
        const { minutes, traffic } = await travelTimes.test(travel, address);
        return { ok: true, message: `${formatDrive(minutes)} from home${traffic ? ` in ${traffic} traffic` : ""}, says ${TRAVEL_PROVIDER_NAME[travel.provider]}` };
      } catch (err) {
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    admin.post<{ Body: { url?: unknown } }>("/api/admin/test/go2rtc", async (req, reply) => {
      try {
        const streams = await listGo2rtcStreams(normalizeUrl(req.body?.url));
        return { ok: true, message: `Connected. Streams: ${streams.join(", ") || "none"}` };
      } catch (err) {
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    // Music Assistant's players, for the room control picker, with a display's token.
    admin.post<{ Body: { url?: unknown; token?: unknown; displayId?: unknown } }>("/api/admin/musicassistant/players", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const saved = store.get().displays.find((d) => d.id === req.body?.displayId)?.musicAssistantToken ?? "";
      const token = resolveToken(req.body?.token, saved);
      if (!url || !token) return reply.code(400).send({ error: "Enter the Music Assistant URL and this display's token" });
      const m = new MusicAssistant(() => ({ url, token }), images);
      try {
        return await m.choices();
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      } finally {
        m.client.close();
      }
    });

    // Test a display's Music Assistant token against the Music Assistant URL.
    admin.post<{ Body: { url?: unknown; token?: unknown; displayId?: unknown } }>("/api/admin/test/musicassistant", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const saved = store.get().displays.find((d) => d.id === req.body?.displayId)?.musicAssistantToken ?? "";
      const token = resolveToken(req.body?.token, saved);
      if (!url || !token) return reply.code(400).send({ ok: false, message: "Enter the Music Assistant URL and this display's token" });
      try {
        return { ok: true, message: await testMusicAssistant({ url, token }) };
      } catch (err) {
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    admin.get("/api/admin/ha/catalog", async (_req, reply) => {
      const { ha } = store.get().connections;
      try {
        return await fetchCatalog(ha.url, ha.token);
      } catch (err) {
        const code = err instanceof HaError && err.code === "not_configured" ? 409 : 502;
        if (code === 502) app.log.warn(`Loading the Home Assistant catalog failed: ${(err as Error).message}`);
        return reply.code(code).send({ error: (err as Error).message });
      }
    });

    // The Vikunja projects a display's token can see, for its task list picker.
    admin.post<{ Body: { url?: unknown; token?: unknown; displayId?: unknown } }>("/api/admin/vikunja/projects", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const token = vikunjaToken(req.body?.token, req.body?.displayId);
      if (!url || !token) return reply.code(400).send({ error: "Enter the Vikunja URL and this display's token" });
      try {
        return await listVikunjaProjects(url, token);
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    });

    admin.get("/api/admin/go2rtc/streams", async (_req, reply) => {
      try {
        return await listGo2rtcStreams(store.get().connections.go2rtc.url);
      } catch (err) {
        return reply.code(502).send({ error: (err as Error).message });
      }
    });

    // ---- Logging ----

    admin.get<{ Querystring: { since?: string } }>("/api/admin/logs", async (req) => ({
      level: app.log.level,
      files: logSettings.files,
      entries: logs.since(Number(req.query.since) || 0),
    }));

    admin.put<{ Body: { level?: unknown } }>("/api/admin/logs/level", async (req, reply) => {
      const next = req.body?.level;
      if (!isLogLevel(next)) return reply.code(400).send({ error: "Unknown log level" });
      // Request loggers are children made per request, so new requests pick this up.
      app.log.level = next;
      logSettings.level = next;
      await saveLogSettings(opts.dataDir, logSettings);
      app.log.warn(`Log level set to ${next}`);
      return { level: next };
    });

    admin.put<{ Body: unknown }>("/api/admin/logs/files", async (req) => {
      logSettings.files = normalizeLogFileSettings(req.body, logSettings.files);
      logFiles.configure(logSettings.files);
      await saveLogSettings(opts.dataDir, logSettings);
      const f = logSettings.files;
      app.log.warn(
        f.enabled
          ? `Log files: keep ${f.retentionDays} days, ${f.maxFileMB} MB per file, ${f.maxTotalMB} MB in all`
          : "Log files turned off",
      );
      return { files: logSettings.files, list: logFiles.list() };
    });

    admin.get("/api/admin/logs/files", async () => ({ files: logSettings.files, list: logFiles.list() }));

    admin.get<{ Params: { name: string } }>("/api/admin/logs/files/:name", async (req, reply) => {
      const file = logFiles.pathOf(req.params.name);
      if (!file || !existsSync(file)) return reply.code(404).send({ error: "No such log file" });
      const { createReadStream } = await import("node:fs");
      return reply
        .header("Content-Type", "text/plain; charset=utf-8")
        .header("Content-Disposition", `attachment; filename="${req.params.name}"`)
        .header("Cache-Control", "no-store")
        .send(createReadStream(file));
    });

    admin.delete("/api/admin/logs", async () => {
      logs.clear();
      return { ok: true };
    });

    // Live logs as server-sent events. A reconnecting browser sends
    // Last-Event-ID, so it gets the lines it missed from the buffer.
    admin.get<{ Querystring: { since?: string } }>("/api/admin/logs/stream", (req, reply) => {
      reply.hijack();
      const res = reply.raw;
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write(": connected\n\n");
      const send = (e: { seq: number }) => res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
      const since = Number(req.headers["last-event-id"] ?? req.query.since) || 0;
      for (const e of logs.since(since)) send(e);
      const unsubscribe = logs.subscribe(send);
      const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
      const stop = () => {
        clearInterval(ping);
        unsubscribe();
        logStreams.delete(stop);
        res.end();
      };
      logStreams.add(stop);
      req.raw.on("close", stop);
    });
  });

  // ---- Frontend ------------------------------------------------------------

  if (opts.webDir && existsSync(path.join(opts.webDir, "index.html"))) {
    await app.register(fastifyStatic, {
      root: opts.webDir,
      index: false,
      wildcard: false,
      setHeaders: (res, filePath) => {
        // Vite fingerprints everything under assets/, so it can be cached forever.
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.header("Cache-Control", "public, max-age=31536000, immutable");
        } else {
          res.header("Cache-Control", "no-cache");
        }
      },
    });
    app.get("/", (_req, reply) => reply.sendFile("index.html"));
    app.get("/admin", (_req, reply) => reply.sendFile("admin.html"));
    app.get<{ Params: { id: string } }>("/d/:id", (req, reply) => {
      if (!DISPLAY_ID_RE.test(req.params.id)) return reply.code(404).send();
      return reply.sendFile("display.html");
    });
  }

  return app;
}
