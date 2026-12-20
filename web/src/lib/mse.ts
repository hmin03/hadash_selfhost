/**
 * Play a go2rtc stream through the dashboard server using Media Source
 * Extensions, following go2rtc's own video-rtc.js protocol: once the
 * MediaSource opens we send the codecs we support, go2rtc answers with the
 * chosen MIME type, then streams fMP4 segments as binary frames.
 */

const CODECS = [
  "avc1.640029",
  "avc1.64002A",
  "avc1.640033",
  "hvc1.1.6.L153.B0",
  "mp4a.40.2",
  "mp4a.40.5",
  "flac",
  "opus",
];

type MSCtor = typeof MediaSource;

function mediaSourceCtor(): MSCtor | null {
  const w = window as unknown as { ManagedMediaSource?: MSCtor; MediaSource?: MSCtor };
  return w.ManagedMediaSource ?? w.MediaSource ?? null;
}

export function mseSupported(): boolean {
  return mediaSourceCtor() !== null;
}

/**
 * Start playback into `video`: the display's doorbell, or its grid camera
 * number `camera` when given. Returns a stop function. Calls onError if the
 * stream fails.
 */
export function playGo2rtc(video: HTMLVideoElement, displayId: string, onError: () => void, camera?: number): () => void {
  const MS = mediaSourceCtor();
  if (!MS) {
    onError();
    return () => {};
  }
  const ms = new MS();
  const managed = "ManagedMediaSource" in window;
  let objectUrl = "";
  if (managed) {
    (video as HTMLVideoElement & { disableRemotePlayback: boolean }).disableRemotePlayback = true;
    video.srcObject = ms as unknown as MediaStream;
  } else {
    objectUrl = URL.createObjectURL(ms);
    video.src = objectUrl;
  }

  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  let ws: WebSocket | null = null;
  let sb: SourceBuffer | null = null;
  const pending: ArrayBuffer[] = [];
  let stopped = false;
  let failed = false;

  const fail = () => {
    if (failed || stopped) return;
    failed = true;
    onError();
  };

  const pump = () => {
    if (!sb || sb.updating) return;
    const next = pending.shift();
    if (next) {
      try {
        sb.appendBuffer(next);
      } catch {
        fail();
      }
      return;
    }
    // Keep about 5 seconds buffered and stay at the live edge.
    const buf = sb.buffered;
    if (buf.length) {
      const end = buf.end(buf.length - 1);
      const start = buf.start(0);
      if (end - start > 10 && !sb.updating) {
        try {
          sb.remove(start, end - 5);
        } catch {
          /* ignore */
        }
      }
      if (end - video.currentTime > 2) video.currentTime = end - 0.3;
    }
  };

  ms.addEventListener("sourceopen", () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const query = new URLSearchParams({ display: displayId });
    if (camera !== undefined) query.set("camera", String(camera));
    ws = new WebSocket(`${proto}//${location.host}/api/go2rtc/ws?${query}`);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      const supported = CODECS.filter((c) => MS.isTypeSupported(`video/mp4; codecs="${c}"`)).join();
      ws?.send(JSON.stringify({ type: "mse", value: supported }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        const msg = JSON.parse(ev.data) as { type?: string; value?: string };
        if (msg.type === "mse" && msg.value) {
          try {
            sb = ms.addSourceBuffer(msg.value);
            sb.mode = "segments";
            sb.addEventListener("updateend", pump);
          } catch {
            fail();
          }
        } else if (msg.type === "error") {
          fail();
        }
        return;
      }
      pending.push(ev.data as ArrayBuffer);
      if (pending.length > 200) pending.splice(0, pending.length - 50);
      pump();
    };
    ws.onclose = () => fail();
    ws.onerror = () => fail();
  });

  video.muted = true;
  video.playsInline = true;
  video.play().catch(() => {});

  return () => {
    stopped = true;
    ws?.close();
    video.removeAttribute("src");
    video.srcObject = null;
    video.load();
  };
}
