import WebSocket from "ws";
import { haWebSocketUrl } from "./client.js";
import { rejectReason } from "./filter.js";

export interface ProxyContext {
  haUrl: string;
  token: string;
  /** Looked up on every message so admin edits apply without reconnecting. */
  allowlist: () => Set<string> | null;
  /**
   * Entities the display's subscribe_entities is limited to. Without this,
   * HA streams every state change in the house to every tablet.
   */
  watchList?: () => string[] | null;
  log?: (msg: string) => void;
}

const MAX_QUEUE = 200;

/**
 * Relay one dashboard WebSocket to Home Assistant.
 *
 * The server answers HA's auth handshake with the stored token, then tells
 * the dashboard `auth_ok`. After that, HA -> dashboard traffic is passed
 * through untouched and dashboard -> HA traffic goes through the filter.
 */
export function relayToHa(client: WebSocket, ctx: ProxyContext): void {
  const send = (obj: unknown) => {
    if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(obj));
  };

  if (!ctx.haUrl || !ctx.token) {
    send({ type: "auth_invalid", message: "Home Assistant is not configured. Open /admin to set it up." });
    client.close(4001, "not configured");
    return;
  }

  let ready = false;
  let closed = false;
  const queue: string[] = [];
  const upstream = new WebSocket(haWebSocketUrl(ctx.haUrl));

  const closeBoth = (code = 1000, reason = "") => {
    if (closed) return;
    closed = true;
    if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) {
      client.close(code, reason);
    }
    if (upstream.readyState === WebSocket.OPEN) upstream.close();
    else if (upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
  };

  const forward = (raw: string) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof msg !== "object" || msg === null || Array.isArray(msg)) return;
    const allowed = ctx.allowlist();
    if (!allowed) {
      closeBoth(4004, "display removed");
      return;
    }
    const reason = rejectReason(msg, allowed);
    if (reason) {
      ctx.log?.(`HA proxy refused ${String(msg.type)}: ${reason}`);
      if (typeof msg.id === "number") {
        send({ id: msg.id, type: "result", success: false, error: { code: "not_allowed", message: reason } });
      }
      return;
    }
    if (msg.type === "subscribe_entities" && ctx.watchList) {
      const ids = ctx.watchList();
      if (!ids) {
        closeBoth(4004, "display removed");
        return;
      }
      upstream.send(JSON.stringify({ ...msg, entity_ids: ids }));
      return;
    }
    upstream.send(raw);
  };

  upstream.on("message", (data) => {
    const raw = data.toString();
    if (ready) {
      if (client.readyState === WebSocket.OPEN) client.send(raw);
      return;
    }
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === "auth_required") {
      upstream.send(JSON.stringify({ type: "auth", access_token: ctx.token }));
    } else if (msg.type === "auth_ok") {
      ready = true;
      send({ type: "auth_ok", ha_version: msg.ha_version });
      for (const q of queue.splice(0)) forward(q);
    } else if (msg.type === "auth_invalid") {
      send({ type: "auth_invalid", message: "Home Assistant rejected the stored token. Check it in /admin." });
      closeBoth(4003, "auth invalid");
    }
  });

  upstream.on("error", (err) => {
    ctx.log?.(`HA upstream error: ${err.message}`);
    closeBoth(1011, "upstream error");
  });
  upstream.on("close", () => closeBoth(1012, "upstream closed"));

  client.on("message", (data) => {
    const raw = data.toString();
    if (!ready) {
      if (queue.length >= MAX_QUEUE) {
        closeBoth(1008, "too many messages before auth");
        return;
      }
      queue.push(raw);
      return;
    }
    forward(raw);
  });
  client.on("close", () => closeBoth());
  client.on("error", () => closeBoth());
}
