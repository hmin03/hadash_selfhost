import { existsSync } from "node:fs";
import path from "node:path";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { displayEntityAllowlist, SECRET_MASK } from "../../shared/types.js";
import { AdminAuth, readCookie, SESSION_COOKIE } from "./auth.js";
import { normalizeUrl, DISPLAY_ID_RE } from "./config/normalize.js";
import { ConfigStore } from "./config/store.js";
import { fetchCatalog, haCommands, HaError } from "./ha/client.js";
import { relayToHa } from "./ha/proxy.js";
import { listGo2rtcStreams } from "./integrations/go2rtc.js";
import { listVikunjaProjects } from "./integrations/vikunja.js";

export interface AppOptions {
  dataDir: string;
  /** Built frontend (vite output). Skipped when missing, e.g. in tests. */
  webDir?: string;
  adminPassword?: string;
  /** Set the Secure flag on the session cookie (when served over HTTPS). */
  secureCookies?: boolean;
  logger?: boolean;
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true, bodyLimit: 1024 * 1024 });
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
      relayToHa(socket, {
        haUrl: ha.url,
        token: ha.token,
        allowlist: () => {
          const cfg = store.get();
          const display = cfg.displays.find((d) => d.id === displayId);
          return display ? displayEntityAllowlist(display, cfg.alertRules) : null;
        },
        log: (m) => app.log.info({ display: displayId }, m),
      });
    },
  );

  // ---- Admin ---------------------------------------------------------------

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
        return reply.code(502).send({ ok: false, message: (err as Error).message });
      }
    });

    admin.post<{ Body: { url?: unknown; token?: unknown } }>("/api/admin/test/vikunja", async (req, reply) => {
      const url = normalizeUrl(req.body?.url);
      const token = resolveToken(req.body?.token, store.get().connections.vikunja.token);
      try {
        const projects = await listVikunjaProjects(url, token);
        return { ok: true, message: `Connected. ${projects.length} projects found.` };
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

    admin.get("/api/admin/ha/catalog", async (_req, reply) => {
      const { ha } = store.get().connections;
      try {
        return await fetchCatalog(ha.url, ha.token);
      } catch (err) {
        const code = err instanceof HaError && err.code === "not_configured" ? 409 : 502;
        return reply.code(code).send({ error: (err as Error).message });
      }
    });

    admin.get("/api/admin/vikunja/projects", async (_req, reply) => {
      const { vikunja } = store.get().connections;
      try {
        return await listVikunjaProjects(vikunja.url, vikunja.token);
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
