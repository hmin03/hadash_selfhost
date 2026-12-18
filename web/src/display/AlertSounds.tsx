import { useEffect, useRef, useState } from "preact/hooks";
import type { ActiveAlert } from "../../../shared/alerts.js";
import { audioBlocked, playSound, soundLength, unlockAudio } from "../lib/sounds.js";
import "./alert-sounds.css";

type Tracked = { lastPlayed: number; silenced: boolean };

/**
 * Plays each alert's sound when it comes on, then again every `repeatSec`
 * while it stays on, until it clears or someone taps Silence. An alert that
 * clears and comes back sounds again.
 *
 * Alerts arrive most severe first, and only one sound plays at a time, so
 * when several are due the most severe one wins and the rest wait.
 */
export function useAlertSounds(alerts: ActiveAlert[], wantsSound: boolean) {
  const tracked = useRef(new Map<string, Tracked>());
  const busyUntil = useRef(0);
  const [blocked, setBlocked] = useState(() => wantsSound && audioBlocked());
  const [, setTick] = useState(0);
  // Set when the current tap is the one that turned sound on.
  const unlockingTap = useRef(false);
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;

  // Any tap or key press unlocks audio for kiosk browsers that block autoplay.
  useEffect(() => {
    if (!wantsSound) return;
    const unlock = (e?: Event) => {
      if (e?.type === "pointerdown") unlockingTap.current = audioBlocked();
      void unlockAudio().then((ok) => {
        setBlocked(!ok);
        if (ok) check();
      });
    };
    setBlocked(audioBlocked());
    // Some browsers allow audio without a gesture; try right away. (Where they
    // don't, the resume can stay pending until a tap, so don't wait on it.)
    unlock();
    document.addEventListener("pointerdown", unlock, true);
    document.addEventListener("keydown", unlock, true);
    return () => {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
  }, [wantsSound]);

  const check = () => {
    const now = Date.now();
    const live = alertsRef.current.filter((a) => a.sound !== "none");
    const liveIds = new Set(live.map((a) => a.ruleId));
    for (const id of tracked.current.keys()) if (!liveIds.has(id)) tracked.current.delete(id);
    for (const a of live) {
      if (!tracked.current.has(a.ruleId)) tracked.current.set(a.ruleId, { lastPlayed: 0, silenced: false });
    }
    if (now < busyUntil.current || audioBlocked()) return;
    for (const a of live) {
      const t = tracked.current.get(a.ruleId)!;
      if (t.silenced) continue;
      const due = t.lastPlayed === 0 || (a.repeatSec > 0 && now - t.lastPlayed >= a.repeatSec * 1000);
      if (!due) continue;
      playSound(a.sound, a.volume);
      t.lastPlayed = now;
      busyUntil.current = now + soundLength(a.sound) * 1000 + 300;
      return;
    }
  };

  useEffect(() => {
    check();
    setTick((n) => n + 1);
  }, [alerts]);

  useEffect(() => {
    if (!wantsSound) return;
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [wantsSound]);

  // Alerts that will keep sounding until silenced.
  const ringing = alerts.filter(
    (a) => a.sound !== "none" && a.repeatSec > 0 && !tracked.current.get(a.ruleId)?.silenced,
  );

  const silence = () => {
    // The tap that turns sound on shouldn't also silence the alarm before it's heard.
    if (unlockingTap.current) {
      unlockingTap.current = false;
      return;
    }
    for (const a of ringing) {
      const t = tracked.current.get(a.ruleId);
      if (t) t.silenced = true;
    }
    setTick((n) => n + 1);
  };

  return { blocked: wantsSound && blocked, ringing, silence };
}

/** The "tap to turn on sound" hint and the Silence button, over any theme. */
export function AlertSoundControls(props: { blocked: boolean; ringing: ActiveAlert[]; onSilence: () => void }) {
  const top = props.ringing[0];
  return (
    <>
      {top && (
        <button
          type="button"
          class={`hd-silence hd-silence--${top.severity}`}
          onClick={props.onSilence}
        >
          <span class="hd-silence-icon" aria-hidden="true">🔔</span>
          <span class="hd-silence-text">
            <strong>{top.message}</strong>
            <span>
              {props.blocked
                ? "Sound is off on this screen. Tap to turn it on"
                : `Tap to silence${props.ringing.length > 1 ? ` (${props.ringing.length} alerts)` : ""}`}
            </span>
          </span>
        </button>
      )}
      {props.blocked && !top && (
        <div class="hd-sound-hint" role="status">🔇 Tap the screen to turn on alert sounds</div>
      )}
    </>
  );
}
