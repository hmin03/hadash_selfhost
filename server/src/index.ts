import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { isLogLevel } from "./logs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = here.includes(`${path.sep}dist${path.sep}`)
  ? path.resolve(here, "../../../..")
  : path.resolve(here, "../..");

const app = await buildApp({
  dataDir: process.env.DATA_DIR ?? path.join(repoRoot, "data"),
  webDir: process.env.WEB_DIR ?? path.join(repoRoot, "dist", "web"),
  adminPassword: process.env.ADMIN_PASSWORD,
  secureCookies: process.env.SECURE_COOKIES === "true",
  trustProxy: process.env.TRUST_PROXY === "true",
  logger: true,
  logLevel: isLogLevel(process.env.LOG_LEVEL) ? process.env.LOG_LEVEL : undefined,
});

const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: process.env.HOST ?? "0.0.0.0" });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.close().then(() => process.exit(0));
  });
}
