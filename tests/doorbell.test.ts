import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { buildApp } from "../server/src/app.js";
import { ConfigStore } from "../server/src/config/store.js";
import { defaultDisplay } from "../shared/types.js";

let app: FastifyInstance;
let base: string;
let go2rtc: WebSocketServer;
const upstreamRequests: string[] = [];
const upstreamMessages: string[] = [];

beforeAll(async () => {
  // Fake go2rtc: HTTP snapshot + WebSocket MSE endpoint on one port.
  const { createServer } = await import("node:http");
  const http = createServer((req, res) => {
    upstreamRequests.push(req.url ?? "");
    if (req.url?.startsWith("/api/stream.mjpeg")) {
      res.writeHead(200, { "content-type": "multipart/x-mixed-replace; boundary=frame" });
      res.end("--frame\r\nContent-Type: image/jpeg\r\n\r\nJPEG\r\n");
      return;
    }
    res.writeHead(200, { "content-type": "image/jpeg" });
    res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  });
  go2rtc = new WebSocketServer({ server: http });
  go2rtc.on("connection", (ws, req) => {
    upstreamRequests.push(req.url ?? "");
    ws.on("message", (d) => {
      upstreamMessages.push(d.toString());
      ws.send(JSON.stringify({ type: "mse", value: 'video/mp4; codecs="avc1.640029"' }));
      ws.send(Buffer.from([1, 2, 3]), { binary: true });
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));

  const dir = await mkdtemp(path.join(tmpdir(), "hadash-db-"));
  const store = await ConfigStore.open(dir);
  const cfg = store.get();
  cfg.connections.go2rtc = { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}` };
  cfg.displays.find((d) => d.id === "parentS")!.doorbell = { enabled: true, persistent: false, stream: "front_door", format: "mse", personEntity: "binary_sensor.person", timeoutSec: 30 };
  cfg.displays.find((d) => d.id === "frame")!.doorbell = { enabled: false, persistent: true, stream: "front_door_sub", format: "mjpeg", personEntity: "", timeoutSec: 30 };
  cfg.displays.find((d) => d.id === "parentH")!.doorbell = { enabled: false, persistent: false, stream: "front_door", format: "mjpeg", personEntity: "", timeoutSec: 30 };
  cfg.displays.push({
    ...defaultDisplay("kitchen", "Kitchen", "hub", "hub"),
    cameras: [
      { stream: "driveway", name: "Driveway", format: "mjpeg" },
      { stream: "back yard", name: "", format: "mse" },
    ],
  });
  await store.update(cfg);
  app = await buildApp({ dataDir: dir });
  await app.listen({ port: 0, host: "127.0.0.1" });
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  return () => http.close();
});

afterAll(async () => {
  await app.close();
  go2rtc.close();
});

describe("doorbell proxy", () => {
  it("serves the configured stream's snapshot, and nothing for displays without a doorbell", async () => {
    const res = await fetch(`http://${base}/api/displays/parentS/doorbell.jpg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(upstreamRequests).toContain("/api/frame.jpeg?src=front_door");
    expect((await fetch(`http://${base}/api/displays/kidS/doorbell.jpg`)).status).toBe(404);
    // Stream set but both pop-up and always-on view off: nothing.
    expect((await fetch(`http://${base}/api/displays/parentH/doorbell.jpg`)).status).toBe(404);
  });

  it("serves the always-on view's stream without the pop-up enabled", async () => {
    expect((await fetch(`http://${base}/api/displays/frame/doorbell.jpg`)).status).toBe(200);
    expect(upstreamRequests).toContain("/api/frame.jpeg?src=front_door_sub");
  });

  it("passes the MJPEG stream through for the configured stream only", async () => {
    const res = await fetch(`http://${base}/api/displays/frame/doorbell.mjpeg?src=other_camera`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("multipart/x-mixed-replace; boundary=frame");
    expect(await res.text()).toContain("JPEG");
    expect(upstreamRequests).toContain("/api/stream.mjpeg?src=front_door_sub");
    expect(upstreamRequests.some((u) => u.includes("other_camera"))).toBe(false);
    expect((await fetch(`http://${base}/api/displays/kidS/doorbell.mjpeg`)).status).toBe(404);
    expect((await fetch(`http://${base}/api/displays/parentH/doorbell.mjpeg`)).status).toBe(404);
  });

  it("relays MSE for the configured stream only and drops other client messages", async () => {
    const ws = new WebSocket(`ws://${base}/api/go2rtc/ws?display=parentS&src=other_camera`);
    const got: (string | Buffer)[] = [];
    await new Promise<void>((resolve) => {
      ws.on("open", () => {
        ws.send(JSON.stringify({ type: "webrtc/offer", value: "x" }));
        ws.send(JSON.stringify({ type: "mse", value: "avc1.640029" }));
      });
      ws.on("message", (d, isBinary) => {
        got.push(isBinary ? (d as Buffer) : d.toString());
        if (got.length === 2) resolve();
      });
    });
    expect(upstreamRequests).toContain("/api/ws?src=front_door");
    expect(upstreamMessages).toEqual([JSON.stringify({ type: "mse", value: "avc1.640029" })]);
    expect(String(got[0])).toContain("video/mp4");
    expect(Buffer.isBuffer(got[1])).toBe(true);
    ws.close();
  });
});

describe("camera grid proxy", () => {
  it("serves each configured camera's snapshot by position, and nothing past the end", async () => {
    const res = await fetch(`http://${base}/api/displays/kitchen/cameras/0/snapshot.jpg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(upstreamRequests).toContain("/api/frame.jpeg?src=driveway");
    expect((await fetch(`http://${base}/api/displays/kitchen/cameras/1/snapshot.jpg`)).status).toBe(200);
    expect(upstreamRequests).toContain("/api/frame.jpeg?src=back%20yard");
    expect((await fetch(`http://${base}/api/displays/kitchen/cameras/2/snapshot.jpg`)).status).toBe(404);
    expect((await fetch(`http://${base}/api/displays/kitchen/cameras/-1/snapshot.jpg`)).status).toBe(404);
    expect((await fetch(`http://${base}/api/displays/kitchen/cameras/driveway/snapshot.jpg`)).status).toBe(404);
    // A display without cameras has none to serve.
    expect((await fetch(`http://${base}/api/displays/parentS/cameras/0/snapshot.jpg`)).status).toBe(404);
  });

  it("passes a grid camera's MJPEG stream through", async () => {
    const res = await fetch(`http://${base}/api/displays/kitchen/cameras/0/stream.mjpeg?src=other_camera`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("JPEG");
    expect(upstreamRequests).toContain("/api/stream.mjpeg?src=driveway");
    expect(upstreamRequests.some((u) => u.includes("other_camera"))).toBe(false);
  });

  it("relays MSE for a grid camera, and refuses one that isn't configured", async () => {
    const ws = new WebSocket(`ws://${base}/api/go2rtc/ws?display=kitchen&camera=1`);
    await new Promise<void>((resolve) => {
      ws.on("open", () => ws.send(JSON.stringify({ type: "mse", value: "avc1.640029" })));
      ws.on("message", () => resolve());
    });
    expect(upstreamRequests).toContain("/api/ws?src=back+yard");
    ws.close();

    const bad = new WebSocket(`ws://${base}/api/go2rtc/ws?display=kitchen&camera=5`);
    const code = await new Promise<number>((resolve) => bad.on("close", (c) => resolve(c)));
    expect(code).toBe(4004);
  });

  it("doesn't serve the doorbell through a camera number, or a camera through the doorbell", async () => {
    expect((await fetch(`http://${base}/api/displays/frame/cameras/0/snapshot.jpg`)).status).toBe(404);
    // The hub's doorbell has no stream set, so its doorbell endpoint is empty even with cameras.
    expect((await fetch(`http://${base}/api/displays/kitchen/doorbell.jpg`)).status).toBe(404);
  });
});
