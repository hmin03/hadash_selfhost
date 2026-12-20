import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BUILD_HEADER, buildApp } from "../server/src/app.js";

async function buildHeader(html: string | null) {
  const dataDir = await mkdtemp(path.join(tmpdir(), "hadash-build-"));
  const webDir = await mkdtemp(path.join(tmpdir(), "hadash-web-"));
  await writeFile(path.join(dataDir, "config.json"), JSON.stringify({ displays: [{ id: "p", kind: "parent" }] }));
  if (html !== null) await writeFile(path.join(webDir, "display.html"), html);
  const app = await buildApp({ dataDir, webDir, adminPassword: "pw", logger: false });
  const r = await app.inject({ method: "GET", url: "/api/displays/p" });
  await app.close();
  return r.headers[BUILD_HEADER];
}

describe("display build id", () => {
  it("changes with the web build so open displays reload", async () => {
    const a = await buildHeader('<script src="/assets/display-aaa.js"></script>');
    const b = await buildHeader('<script src="/assets/display-bbb.js"></script>');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(b).not.toBe(a);
  });

  it("is left out without a built web app", async () => {
    expect(await buildHeader(null)).toBeUndefined();
  });
});
