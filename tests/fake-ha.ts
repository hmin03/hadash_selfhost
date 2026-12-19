import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

/** Music Assistant item as HA's music_assistant actions return it. */
const maItem = (base: string, kind: string, n: number, extra: Record<string, unknown> = {}) => ({
  media_type: kind,
  uri: `library://${kind}/${n}`,
  name: `${kind} ${n}`,
  version: "",
  image: `${base}/img/${kind}-${n}.jpg`,
  favorite: n === 1,
  ...extra,
});

/**
 * A tiny stand-in for HA's WebSocket API, enough for the proxy and catalog,
 * plus the REST states and media_player_proxy endpoints and Music Assistant
 * actions for the media player sheet. media_player.ma_kitchen is a Music
 * Assistant player; media_player.tv is not.
 */
export async function startFakeHa(token: string) {
  const http = createServer((req, res) => {
    const url = req.url ?? "";
    if (url.startsWith("/img/")) return res.writeHead(200, { "content-type": "image/jpeg" }).end(`IMG:${url}`);
    if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    if (url === "/api/states/media_player.ma_kitchen") {
      return res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ state: "playing", attributes: { entity_picture: "/api/media_player_proxy/media_player.ma_kitchen?token=t&cache=abc" } }));
    }
    if (url.startsWith("/api/media_player_proxy/media_player.ma_kitchen")) return res.writeHead(200, { "content-type": "image/png" }).end("ARTDATA");
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server: http, path: "/api/websocket" });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const received: Record<string, unknown>[] = [];

  wss.on("connection", (ws: WebSocket) => {
    let authed = false;
    ws.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.0" }));
    ws.on("message", (data) => {
      const msg = JSON.parse(data.toString());
      received.push(msg);
      if (msg.type === "auth") {
        authed = msg.access_token === token;
        ws.send(JSON.stringify(authed ? { type: "auth_ok", ha_version: "2026.12.0" } : { type: "auth_invalid", message: "bad" }));
        if (!authed) ws.close();
        return;
      }
      if (!authed) return ws.close();
      const result = (r: unknown) => ws.send(JSON.stringify({ id: msg.id, type: "result", success: true, result: r }));
      switch (msg.type) {
        case "get_config":
          return result({ location_name: "Home", latitude: 30, longitude: -97 });
        case "config/area_registry/list":
          return result([{ area_id: "kids_room", name: "Kids room" }]);
        case "config/device_registry/list":
          return result([{ id: "dev1", area_id: "kids_room" }]);
        case "config/entity_registry/list":
          return result([
            { entity_id: "light.kids_room", device_id: "dev1", area_id: null, disabled_by: null, hidden_by: null },
            { entity_id: "light.hidden", device_id: null, area_id: null, disabled_by: null, hidden_by: "user" },
          ]);
        case "get_states":
          return result([
            { entity_id: "light.kids_room", state: "on", attributes: { friendly_name: "Kids light" } },
            { entity_id: "light.hidden", state: "off", attributes: {} },
            { entity_id: "calendar.family", state: "off", attributes: { friendly_name: "Family" } },
          ]);
        case "supported_features":
          return result(null);
        case "subscribe_entities":
          result(null);
          return ws.send(
            JSON.stringify({
              id: msg.id,
              type: "event",
              event: { a: { "light.kids_room": { s: "on", a: { friendly_name: "Kids light" }, c: "c1", lc: 1 } } },
            }),
          );
        case "config/entity_registry/get":
          if (msg.entity_id === "media_player.ma_kitchen") return result({ entity_id: msg.entity_id, platform: "music_assistant", config_entry_id: "ma_entry" });
          if (msg.entity_id === "media_player.tv") return result({ entity_id: msg.entity_id, platform: "cast", config_entry_id: "cast_entry" });
          return ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "not_found", message: "Entity not found" } }));
        case "call_service": {
          if (msg.domain !== "music_assistant" || !msg.return_response) return result({ context: { id: "c" } });
          const d = msg.service_data ?? {};
          if (msg.service === "get_library") {
            const items = [1, 2].map((n) => maItem(base, d.media_type, n));
            return result({ context: {}, response: { items: d.favorite ? items.slice(0, 1) : items, limit: d.limit, offset: d.offset, order_by: d.order_by, media_type: d.media_type } });
          }
          if (msg.service === "search") {
            const artist = maItem(base, "artist", 7);
            return result({
              context: {},
              response: {
                artists: [artist],
                albums: [],
                tracks: [maItem(base, "track", 3, { artists: [{ ...artist, image: null }], album: maItem(base, "album", 4), image: null })],
                playlists: [],
                radio: [],
                audiobooks: [],
                podcasts: [],
              },
            });
          }
          if (msg.service === "get_queue") {
            const q: Record<string, unknown> = { queue_id: "q", active: true, name: "Kitchen", items: 40, shuffle_enabled: true, repeat_mode: "all", current_index: 5, elapsed_time: 10, current_item: null, next_item: null };
            if (d.limit) q.queue_items = [5, 6].map((n) => ({ queue_item_id: `qi${n}`, name: `Song ${n}`, duration: 200, media_item: maItem(base, "track", n) }));
            return result({ context: {}, response: { [msg.target.entity_id]: q } });
          }
          return result({ context: {}, response: {} });
        }
        default:
          return ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "unknown_command" } }));
      }
    });
  });

  return {
    url: base,
    received,
    close: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => http.close(() => r()));
      }),
  };
}
