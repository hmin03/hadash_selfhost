import { useEffect, useRef } from "preact/hooks";

/** How long a finger has to stay down to count as a long press. */
export const LONG_PRESS_MS = 500;
/** A finger that drifts further than this is scrolling, not pressing. */
const MOVE_SLOP_PX = 12;

/**
 * Long press for a tile's button. Spread `handlers` on the button and guard
 * its click with `consumed()`, so the tap action doesn't also run when the
 * finger lifts after a long press. A right click (or the context-menu key)
 * counts as a long press too. With no callback it does nothing.
 */
export function useLongPress(onLongPress: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const fired = useRef(false);
  const firedAt = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const cb = useRef(onLongPress);
  cb.current = onLongPress;

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    start.current = null;
  };
  useEffect(() => cancel, []);

  const fire = () => {
    cancel();
    if (fired.current || !cb.current) return;
    fired.current = true;
    firedAt.current = Date.now();
    navigator.vibrate?.(15);
    cb.current();
  };

  const handlers = onLongPress
    ? {
        onPointerDown: (e: PointerEvent) => {
          if (e.button !== 0) return;
          fired.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          clearTimeout(timer.current);
          timer.current = setTimeout(fire, LONG_PRESS_MS);
        },
        onPointerMove: (e: PointerEvent) => {
          const s = start.current;
          if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_SLOP_PX) cancel();
        },
        onPointerUp: cancel,
        onPointerLeave: cancel,
        onPointerCancel: cancel,
        onContextMenu: (e: Event) => {
          e.preventDefault();
          // Touch browsers send this at about the same moment as our timer; only open once.
          if (Date.now() - firedAt.current < 1000) return;
          fired.current = false;
          fire();
        },
      }
    : {};

  /** True (once) when the click that follows a long press should be ignored. */
  const consumed = () => {
    if (!fired.current) return false;
    fired.current = false;
    return true;
  };

  return { handlers, consumed };
}
