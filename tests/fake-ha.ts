import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

/** A tiny stand-in for HA's WebSocket API, enough for the proxy and catalog. */
export async function startFakeHa(token: string) {
  const wss = new WebSocketServer({ port: 0, path: "/api/websocket" });
  await new Promise<void>((r) => wss.once("listening", () => r()));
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
        case "call_service":
          return result({ context: { id: "c" } });
        default:
          return ws.send(JSON.stringify({ id: msg.id, type: "result", success: false, error: { code: "unknown_command" } }));
      }
    });
  });

  return {
    url: `http://127.0.0.1:${(wss.address() as AddressInfo).port}`,
    received,
    close: () => new Promise<void>((r) => wss.close(() => r())),
  };
}
