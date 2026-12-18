import WebSocket from "ws";

/** go2rtc's WebSocket API URL for one stream. */
export function go2rtcWsUrl(baseUrl: string, stream: string): string {
  const u = new URL(baseUrl);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = `${u.pathname.replace(/\/+$/, "")}/api/ws`;
  u.search = new URLSearchParams({ src: stream }).toString();
  return u.toString();
}

/**
 * Relay a dashboard's MSE session to go2rtc for the display's doorbell stream.
 * The stream name comes from config, never from the browser, and the browser
 * may only send the `mse` codec negotiation message.
 */
export function relayToGo2rtc(client: WebSocket, upstreamUrl: string, log?: (m: string) => void): void {
  let closed = false;
  const queue: string[] = [];
  const upstream = new WebSocket(upstreamUrl);

  const closeBoth = (code = 1000) => {
    if (closed) return;
    closed = true;
    if (client.readyState === WebSocket.OPEN || client.readyState === WebSocket.CONNECTING) client.close(code);
    if (upstream.readyState === WebSocket.OPEN) upstream.close();
    else if (upstream.readyState === WebSocket.CONNECTING) upstream.terminate();
  };

  upstream.on("open", () => {
    for (const q of queue.splice(0)) upstream.send(q);
  });
  upstream.on("message", (data, isBinary) => {
    if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
  });
  upstream.on("error", (err) => {
    log?.(`go2rtc upstream error: ${err.message}`);
    closeBoth(1011);
  });
  upstream.on("close", () => closeBoth(1012));

  client.on("message", (data, isBinary) => {
    if (isBinary) return;
    let msg: { type?: unknown; value?: unknown };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.type !== "mse" || typeof msg.value !== "string" || msg.value.length > 500) return;
    const out = JSON.stringify({ type: "mse", value: msg.value });
    if (upstream.readyState === WebSocket.OPEN) upstream.send(out);
    else if (queue.length < 4) queue.push(out);
  });
  client.on("close", () => closeBoth());
  client.on("error", () => closeBoth());
}
