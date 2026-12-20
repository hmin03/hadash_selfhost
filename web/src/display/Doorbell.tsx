import type { HassEntities } from "home-assistant-js-websocket";
import { useEffect, useRef, useState } from "preact/hooks";
import type { DisplayConfig } from "../../../shared/types.js";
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
 * Live view of the doorbell camera.
 *
 * - "mjpeg": an <img> on the server's MJPEG passthrough. Reconnects every
 *   30 minutes so a silently stalled stream can't freeze the view.
 * - "mse": go2rtc's MSE stream into a <video>.
 *
 * Either way, a failure falls back to a snapshot refreshed every second and
 * retries the live stream a minute later.
 */
export function DoorbellVideo(props: { displayId: string; format: "mjpeg" | "mse"; class?: string }) {
  const { displayId, format } = props;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(format === "mse" && !mseSupported());
  const [tick, setTick] = useState(0);
  const [session, setSession] = useState(() => Date.now());
  const base = `/api/displays/${encodeURIComponent(displayId)}`;
  const cls = `hd-doorbell-media ${props.class ?? ""}`;

  useEffect(() => {
    if (fallback || format !== "mse" || !videoRef.current) return;
    return playGo2rtc(videoRef.current, displayId, () => setFallback(true));
  }, [displayId, fallback, format]);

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

  if (fallback) return <img class={cls} src={`${base}/doorbell.jpg?t=${tick}`} alt="Doorbell camera" />;
  if (format === "mjpeg") {
    return <img key={session} class={cls} src={`${base}/doorbell.mjpeg?s=${session}`} alt="Doorbell camera" onError={() => setFallback(true)} />;
  }
  return <video ref={videoRef} class={cls} autoplay muted playsInline />;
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
