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
 * Live view: MSE stream when possible, otherwise a snapshot refreshed every
 * second. After a stream failure it retries the live stream every minute,
 * so an always-on view recovers from go2rtc or network restarts.
 */
export function DoorbellVideo({ displayId, class: cls }: { displayId: string; class?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [fallback, setFallback] = useState(!mseSupported());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (fallback || !videoRef.current) return;
    return playGo2rtc(videoRef.current, displayId, () => setFallback(true));
  }, [displayId, fallback]);

  useEffect(() => {
    if (!fallback) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    const retry = mseSupported() ? setTimeout(() => setFallback(false), 60_000) : undefined;
    return () => {
      clearInterval(t);
      clearTimeout(retry);
    };
  }, [fallback]);

  return fallback ? (
    <img class={`hd-doorbell-media ${cls ?? ""}`} src={`/api/displays/${encodeURIComponent(displayId)}/doorbell.jpg?t=${tick}`} alt="Doorbell camera" />
  ) : (
    <video ref={videoRef} class={`hd-doorbell-media ${cls ?? ""}`} autoplay muted playsInline />
  );
}

export function DoorbellOverlay(props: { displayId: string; onClose: () => void; dark?: boolean }) {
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
        <DoorbellVideo displayId={props.displayId} />
      </div>
    </div>
  );
}
