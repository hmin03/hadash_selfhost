import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

/**
 * A small stand-in for Music Assistant's WebSocket API: server info, token
 * auth, players and queues, library listings, search, and queue commands.
 * Images are served from /img/. Two players: "kitchen" (playing) and "den".
 */
export async function startFakeMa(tokens: string[]) {
  const http = createServer((req, res) => {
    if ((req.url ?? "").startsWith("/imageproxy")) return res.writeHead(200, { "content-type": "image/png" }).end(`PROXY:${req.url}`);
    if ((req.url ?? "").startsWith("/img/")) return res.writeHead(200, { "content-type": "image/jpeg" }).end(`IMG:${req.url}`);
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server: http, path: "/ws" });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  /** Commands received, with the token their connection signed in with. */
  const received: { command: string; args: Record<string, any>; token: string }[] = [];
  const sockets = new Set<WebSocket>();

  const players = [
    {
      player_id: "kitchen",
      name: "Kitchen speaker",
      available: true,
      enabled: true,
      powered: true,
      playback_state: "playing",
      volume_level: 35,
      volume_muted: false,
      supported_features: ["pause", "seek", "volume_set", "volume_mute", "next_previous", "power"],
      active_source: "kitchen",
      current_media: {
        uri: "library://track/5",
        title: "Under Pressure",
        artist: "Queen",
        album: "Hot Space",
        image_url: `${url}/img/now.jpg`,
        duration: 248,
        elapsed_time: 30,
        elapsed_time_last_updated: 1_800_000_000,
      },
    },
    { player_id: "den", name: "Den", available: true, enabled: true, playback_state: "idle", supported_features: [], current_media: null },
    { player_id: "off", name: "Disabled one", available: true, enabled: false, supported_features: [] },
  ];
  const queues = [{ queue_id: "kitchen", items: 40, shuffle_enabled: true, repeat_mode: "all", current_index: 5 }];
  const item = (kind: string, n: number, extra: Record<string, unknown> = {}) => ({
    media_type: kind,
    uri: `library://${kind}/${n}`,
    name: `${kind} ${n}`,
    version: "",
    favorite: n === 1,
    metadata: { images: [{ type: "thumb", path: `${url}/img/${kind}-${n}.jpg`, provider: "builtin", remotely_accessible: true }] },
    ...extra,
  });

  wss.on("connection", (ws: WebSocket) => {
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
    let token = "";
    ws.send(JSON.stringify({ server_id: "fake", server_version: "2.8.0", schema_version: 30, min_supported_schema_version: 24, name: "Fake MA" }));
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      const ok = (result: unknown) => ws.send(JSON.stringify({ message_id: msg.message_id, result }));
      const err = (code: number, details: string) => ws.send(JSON.stringify({ message_id: msg.message_id, error_code: code, details }));
      if (msg.command === "auth") {
        if (!tokens.includes(msg.args?.token)) {
          err(20, "Invalid token");
          return ws.close();
        }
        token = msg.args.token;
        return ok({ authenticated: true, user: { username: "tablet" } });
      }
      if (!token) return err(20, "Authentication required");
      received.push({ command: msg.command, args: msg.args ?? {}, token });
      const a = msg.args ?? {};
      switch (msg.command) {
        case "players/all":
          return ok(players);
        case "player_queues/all":
          return ok(queues);
        case "player_queues/get_active_queue":
          return ok(queues.find((q) => q.queue_id === a.player_id) ?? null);
        case "player_queues/items":
          return ok(
            [a.offset, a.offset + 1].map((n: number) => ({
              queue_id: a.queue_id,
              queue_item_id: `qi${n}`,
              name: `Song ${n}`,
              duration: 200.4,
              image: { type: "thumb", path: "/music/cover.jpg", provider: "filesystem", remotely_accessible: false, proxy_id: `p${n}` },
              media_item: item("track", n),
            })),
          );
        case "music/playlists/library_items": {
          const list = [item("playlist", 1), item("playlist", 2)];
          // Send it in two chunks, the way Music Assistant streams long listings.
          ws.send(JSON.stringify({ message_id: msg.message_id, result: a.favorite ? [] : [list[1]], partial: true }));
          return ok([list[0]]);
        }
        case "music/search": {
          const artist = item("artist", 7);
          return ok({
            artists: [artist],
            albums: [],
            tracks: [item("track", 3, { artists: [{ ...artist, metadata: undefined }], album: { ...item("album", 4), metadata: undefined, image: { path: `${url}/img/album-4.jpg`, provider: "x", remotely_accessible: true } }, metadata: { images: [] } })],
            playlists: [],
            radio: [],
          });
        }
        default:
          if (msg.command.startsWith("player_queues/") || msg.command.startsWith("players/cmd/")) return ok(null);
          return err(1, `Unknown command ${msg.command}`);
      }
    });
  });

  return {
    url,
    received,
    /** Push an event to every signed-in connection. */
    emit: (event: string, object_id: string, data: unknown) => {
      for (const ws of sockets) ws.send(JSON.stringify({ event, object_id, data }));
    },
    players,
    close: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => http.close(() => r()));
      }),
  };
}
