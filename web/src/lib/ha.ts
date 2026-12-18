import {
  createConnection,
  ERR_INVALID_AUTH,
  type Connection,
  type HaWebSocket,
} from "home-assistant-js-websocket";

/**
 * Connect to Home Assistant through the dashboard server's proxy.
 *
 * The server does the HA auth handshake with the stored token, so the
 * browser never sees it. We only wait for the proxy's `auth_ok`.
 * Failed attempts retry forever with backoff, which is what a wall tablet
 * wants after a Wi-Fi drop or an HA restart.
 */

function proxyUrl(displayId: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/api/ha/ws?display=${encodeURIComponent(displayId)}`;
}

function openOnce(displayId: string): Promise<HaWebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(proxyUrl(displayId)) as HaWebSocket;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      socket.close();
      reject(new Error("timed out connecting"));
    }, 15_000);

    const cleanup = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("error", onClose);
    };
    const onMessage = (ev: MessageEvent) => {
      let msg: { type?: string; ha_version?: string; message?: string };
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      if (msg.type === "auth_ok") {
        settled = true;
        cleanup();
        socket.haVersion = msg.ha_version ?? "";
        resolve(socket);
      } else if (msg.type === "auth_invalid") {
        settled = true;
        cleanup();
        socket.close();
        reject(Object.assign(new Error(msg.message ?? "auth invalid"), { haCode: ERR_INVALID_AUTH }));
      }
    };
    const onClose = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("connection closed"));
    };

    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
    socket.addEventListener("error", onClose);
  });
}

export type ConnectionStatus =
  | { state: "connecting" }
  | { state: "connected"; haVersion: string }
  | { state: "error"; message: string };

export async function connectDisplay(
  displayId: string,
  onStatus: (s: ConnectionStatus) => void,
): Promise<Connection> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const createSocket = async (): Promise<HaWebSocket> => {
    let delay = 1000;
    for (;;) {
      onStatus({ state: "connecting" });
      try {
        const socket = await openOnce(displayId);
        onStatus({ state: "connected", haVersion: socket.haVersion });
        return socket;
      } catch (err) {
        const message = (err as Error).message;
        onStatus({ state: "error", message });
        // A bad token or unconfigured server needs an admin. Keep retrying
        // slowly so the tablet recovers by itself once it is fixed.
        const wait = (err as { haCode?: number }).haCode === ERR_INVALID_AUTH ? 60_000 : delay;
        await sleep(wait);
        delay = Math.min(delay * 2, 30_000);
      }
    }
  };

  const conn = await createConnection({ createSocket });
  conn.addEventListener("disconnected", () => onStatus({ state: "connecting" }));
  conn.addEventListener("ready", () => onStatus({ state: "connected", haVersion: conn.haVersion }));
  return conn;
}

export function displayIdFromPath(pathname = location.pathname): string {
  const m = /^\/d\/([A-Za-z0-9_-]+)/.exec(pathname);
  return m?.[1] ?? new URLSearchParams(location.search).get("display") ?? "";
}
