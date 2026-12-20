import type { HassEntities } from "home-assistant-js-websocket";
import { useEffect, useRef, useState } from "preact/hooks";
import type { DisplayConfig, StreamFormat } from "../../../shared/types.js";
import { mseSupported, playGo2rtc } from "../lib/mse.js";
import "./doorbell.css";

/**
 * Open while the person sensor is on, and for `timeoutSec` after it turns
 * off. Dismissing hides it until the next detection. `?doorbell=test` in the
 * URL opens it for a preview.
 */
export function useDoorbell(display: DisplayConfig | undefined, entities: HassEntities) {
  const preview = new URLSearchParams(location.search).get("doorbell") === "test";
  const [open, setOpen] = useState(preview);
  const dismissed = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const settings = display?.doorbell;
  const state = settings?.enabled && settings.personEntity ? entities[settings.personEntity]?.state : undefined;

  useEffect(() => {
    if (preview || !settings) return;
    if (state === "on") {
      clearTimeout(closeTimer.current);
      if (!dismissed.current) setOpen(true);
    } else {
      dismissed.current = false;
      closeTimer.current = setTimeout(() => setOpen(false), settings.timeoutSec * 1000);
    }
    return () => clearTimeout(closeTimer.current);
  }, [state, settings, preview]);

  const dismiss = () => {
    dismissed.current = state === "on";
    setOpen(false);
  };
  return { open, dismiss };
}

/**
 * Live view of a go2rtc camera: the display's doorbell, or its grid camera
 * number `camera` when given.
 *
 * - "mjpeg": an <img> on the server's MJPEG passthrough. Reconnects every
 *   30 minutes so a silently stalled stream can't freeze the view.
 * - "mse": go2rtc's MSE stream into a <video>.
 *
 * Either way, a failure falls back to a snapshot refreshed every second and
 * retries the live stream a minute later.
 */
export function CameraVideo(props: { displayId: string; format: StreamFormat; camera?: number; label?: string; class?: string }) {
  const { displayId, format, camera } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(format === "mse" && !mseSupported());
  const [tick, setTick] = useState(0);
  const [session, setSession] = useState(() => Date.now());
  const base = `/api/displays/${encodeURIComponent(displayId)}`;
  const urls =
    camera === undefined
      ? { mjpeg: `${base}/doorbell.mjpeg`, jpg: `${base}/doorbell.jpg` }
      : { mjpeg: `${base}/cameras/${camera}/stream.mjpeg`, jpg: `${base}/cameras/${camera}/snapshot.jpg` };
  const alt = props.label ?? "Doorbell camera";
  const cls = `hd-doorbell-media ${props.class ?? ""}`;

  useEffect(() => {
    if (fallback || format !== "mse" || !videoRef.current) return;
    return playGo2rtc(videoRef.current, displayId, () => setFallback(true), camera);
  }, [displayId, fallback, format, camera]);

  useEffect(() => {
    if (fallback || format !== "mjpeg") return;
    const t = setInterval(() => setSession(Date.now()), 30 * 60_000);
    return () => clearInterval(t);
  }, [fallback, format]);

  useEffect(() => {
    if (!fallback) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    const canRetry = format === "mjpeg" || mseSupported();
    const retry = canRetry
      ? setTimeout(() => {
          setSession(Date.now());
          setFallback(false);
        }, 60_000)
      : undefined;
    return () => {
      clearInterval(t);
      clearTimeout(retry);
    };
  }, [fallback, format]);

  if (fallback) return <img class={cls} src={`${urls.jpg}?t=${tick}`} alt={alt} />;
  if (format === "mjpeg") {
    return <img key={session} class={cls} src={`${urls.mjpeg}?s=${session}`} alt={alt} onError={() => setFallback(true)} />;
  }
  return <video ref={videoRef} class={cls} autoplay muted playsInline />;
}

/** Live view of the display's doorbell camera. */
export function DoorbellVideo(props: { displayId: string; format: StreamFormat; class?: string }) {
  return <CameraVideo displayId={props.displayId} format={props.format} class={props.class} />;
}

export function DoorbellOverlay(props: { displayId: string; format: "mjpeg" | "mse"; onClose: () => void; dark?: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div class={`hd-doorbell ${props.dark ? "is-dark" : ""}`} role="dialog" aria-label="Someone is at the door">
      <div class="hd-doorbell-card">
        <header>
          <span class="hd-doorbell-dot" />
          <strong>Someone's at the door</strong>
          <span class="hd-doorbell-time">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}</span>
          <button type="button" onClick={props.onClose} aria-label="Close">
            Close
          </button>
        </header>
        <DoorbellVideo displayId={props.displayId} format={props.format} />
      </div>
    </div>
  );
}
