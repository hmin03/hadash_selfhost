import type { Connection } from "home-assistant-js-websocket";
import { coverAction, type Tile } from "./controls.js";

/**
 * Quick up / stop / down buttons for a cover tile (blinds, shades, garage
 * doors). They sit in the theme's own stepper row, so each theme styles them
 * like its thermostat buttons. Tapping the tile's icon or name still opens
 * the full panel. Stop shows only when the cover supports it.
 */
export function CoverButtons(props: { tile: Tile; conn: Connection; class: string; as?: "div" | "span" }) {
  const { tile, conn } = props;
  const Tag = props.as ?? "div";
  const run = (action: "open" | "stop" | "close") => void coverAction(conn, tile, action)?.catch(() => {});
  return (
    <Tag class={`${props.class} ctl-cover`}>
      <button type="button" disabled={tile.unavailable} onClick={() => run("open")} aria-label={`Open ${tile.name}`}>
        ▲
      </button>
      {tile.canStop && (
        <button type="button" disabled={tile.unavailable} onClick={() => run("stop")} aria-label={`Stop ${tile.name}`}>
          ■
        </button>
      )}
      <button type="button" disabled={tile.unavailable} onClick={() => run("close")} aria-label={`Close ${tile.name}`}>
        ▼
      </button>
    </Tag>
  );
}
