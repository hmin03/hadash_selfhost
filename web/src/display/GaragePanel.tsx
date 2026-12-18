import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useState } from "preact/hooks";
import { doorStatus, garageActions as act, isMoving, openness, readGarageDoor } from "./garage.js";
import "./garage.css";

/** The sheet closes itself after this long without a tap. */
const IDLE_CLOSE_MS = 60_000;

/**
 * Garage door controls: open, stop, close, open to a position, the opener's
 * light and remote lockout, and obstruction, motion and motor status. Laid
 * out for a ratgdo (ESPHome); works for any Home Assistant cover.
 */
export function GaragePanel(props: { entityId: string; name: string; entities: HassEntities; conn: Connection | null; onClose: () => void }) {
  const { conn, onClose } = props;
  const g = readGarageDoor(props.entityId, props.entities);
  const [poke, setPoke] = useState(0);
  /** Slider value while it's being dragged. */
  const [dragging, setDragging] = useState<number | null>(null);
  const disabled = !conn || g.unavailable;
  const moving = isMoving(g);
  const open = openness(g);
  const run = (p: Promise<unknown> | undefined) => void p?.catch(() => {});

  useEffect(() => {
    const timer = setTimeout(onClose, IDLE_CLOSE_MS);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, poke]);

  const facts: { text: string; warn?: boolean }[] = [];
  if (g.obstructed !== null) facts.push(g.obstructed ? { text: "Obstruction!", warn: true } : { text: "Path clear" });
  if (g.motion !== null) facts.push({ text: g.motion ? "Motion in garage" : "No motion" });
  if (g.motorRunning) facts.push({ text: "Motor running" });
  if (g.openings !== null) facts.push({ text: `${g.openings.toLocaleString()} openings` });

  return (
    <div class="ev-backdrop gar-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article
        class={`ev-sheet gar-sheet gar-sheet--${g.state} ${g.obstructed ? "is-obstructed" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${props.name} garage door`}
        onClick={() => setPoke((n) => n + 1)}
      >
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title">{props.name}</h2>

        <div class="gar-now">
          <div class="gar-door" aria-hidden="true">
            <div class="gar-door-gap" />
            <div class="gar-door-panels" style={{ height: `${100 - open}%` }} />
          </div>
          <div class="gar-now-facts">
            <span class="gar-status">{doorStatus(g)}</span>
            {facts.map((f) => (
              <span key={f.text} class={f.warn ? "gar-warn" : ""}>
                {f.text}
              </span>
            ))}
          </div>
        </div>

        <div class="gar-actions">
          <button
            type="button"
            class={`gar-act gar-act--open ${g.state === "opening" ? "is-on" : ""}`}
            disabled={disabled || (g.state === "open" && (g.position === null || g.position >= 100))}
            onClick={() => conn && run(act.open(conn, g))}
          >
            <span class="gar-act-icon">▲</span>Open
          </button>
          {g.canStop && (
            <button type="button" class={`gar-act gar-act--stop ${moving ? "is-on" : ""}`} disabled={disabled || !moving} onClick={() => conn && run(act.stop(conn, g))}>
              <span class="gar-act-icon">■</span>Stop
            </button>
          )}
          <button
            type="button"
            class={`gar-act gar-act--close ${g.state === "closing" ? "is-on" : ""}`}
            disabled={disabled || g.state === "closed"}
            onClick={() => conn && run(act.close(conn, g))}
          >
            <span class="gar-act-icon">▼</span>Close
          </button>
        </div>

        {g.canSetPosition && g.position !== null && (
          <label class="gar-row gar-position">
            <span class="gar-row-label">
              Open to <strong>{dragging ?? g.position}%</strong>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={dragging ?? g.position}
              disabled={disabled}
              onInput={(e) => setDragging(Number((e.target as HTMLInputElement).value))}
              onChange={(e) => {
                const v = Number((e.target as HTMLInputElement).value);
                setDragging(null);
                if (conn && v !== g.position) run(act.setPosition(conn, g, v));
              }}
            />
          </label>
        )}

        {(g.light || g.remotes) && (
          <div class="gar-toggles">
            {g.light && (
              <button
                type="button"
                class={`gar-toggle ${g.light.on ? "is-on" : ""}`}
                role="switch"
                aria-checked={g.light.on}
                disabled={!conn || g.light.unavailable}
                onClick={() => conn && run(act.toggleLight(conn, g))}
              >
                <span class="gar-toggle-label">Light</span>
                <span class="gar-toggle-state">{g.light.unavailable ? "Offline" : g.light.on ? "On" : "Off"}</span>
              </button>
            )}
            {g.remotes && (
              <button
                type="button"
                class={`gar-toggle ${g.remotes.locked ? "is-on gar-toggle--locked" : ""}`}
                role="switch"
                aria-checked={g.remotes.locked}
                disabled={!conn || g.remotes.unavailable}
                onClick={() => conn && run(act.setRemotesLocked(conn, g, !g.remotes!.locked))}
              >
                <span class="gar-toggle-label">Remotes</span>
                <span class="gar-toggle-state">{g.remotes.unavailable ? "Offline" : g.remotes.locked ? "Locked out" : "Working"}</span>
              </button>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
