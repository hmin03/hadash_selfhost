import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

/**
 * A tiny stand-in for HA's WebSocket API, enough for the proxy and catalog,
 * plus the REST states and media_player_proxy endpoints for media player
 * cover art (media_player.ma_kitchen).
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
  const fake = {
    /** calendar.get_events answer, by calendar entity id. */
    calendarEvents: {} as Record<string, { events: Record<string, string>[] }>,
    /** Waze's routes. Null when the integration isn't set up. */
    wazeRoutes: null as { name?: string; duration: number }[] | null,
    /** The same routes timed without current traffic. */
    wazeUsual: [] as { name?: string; duration: number }[],
  };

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
        case "call_service":
          if (msg.domain === "calendar" && msg.service === "get_events") return result({ response: fake.calendarEvents });
          if (msg.domain === "waze_travel_time") {
            if (fake.wazeRoutes) return result({ response: { routes: msg.service_data.realtime ? fake.wazeRoutes : fake.wazeUsual } });
            return ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "not_found", message: "Action not found" } }));
          }
          return result({ context: { id: "c" } });
        default:
          return ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "unknown_command" } }));
      }
    });
  });

  return {
    url: base,
    fake,
    received,
    close: () =>
      new Promise<void>((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => http.close(() => r()));
      }),
  };
}
