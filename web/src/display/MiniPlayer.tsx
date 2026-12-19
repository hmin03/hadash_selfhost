import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useState } from "preact/hooks";
import { isMaPlayerId, type MaPlayerState } from "../../../shared/media.js";
import type { Tile } from "./controls.js";
import { artUrl, livePosition, playerControls, playerFor, type Player, type PlayerControls } from "./media.js";
import "./mini-player.css";

/** What a room-control tile needs to show a media player's mini panel. */
export interface MediaContext {
  displayId: string;
  entities: HassEntities;
  maPlayers: Record<string, MaPlayerState>;
  conn: Connection | null;
}

export interface Mini {
  player: Player;
  ctl: PlayerControls;
  canAct: boolean;
  art: string | null;
}

/** Playing, or paused with a track loaded so it can be resumed. */
export function showsMini(p: Player): boolean {
  return !p.unavailable && (p.playing || (p.state === "paused" && !!p.title));
}

/**
 * A media player tile turns into a mini player while music is playing, and
 * stays one while paused with something loaded so it can be resumed. Returns
 * null for every other tile.
 */
export function useMini(tile: Tile, ctx: MediaContext | undefined): Mini | null {
  const on = tile.kind === "media" && !tile.unavailable && !!ctx;
  const player = on ? playerFor(tile.entityId, ctx.entities, ctx.maPlayers) : null;
  const showing = !!player && showsMini(player);
  useTick(showing && !!player?.playing);
  if (!showing || !ctx) return null;
  const isMa = isMaPlayerId(tile.entityId);
  return {
    player,
    ctl: playerControls(ctx.displayId, ctx.conn, player, isMa),
    canAct: isMa || !!ctx.conn,
    art: artUrl(ctx.displayId, player),
  };
}

function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

const run = (p: Promise<unknown> | undefined) => void p?.catch(() => {});

/** Cover art, or a note when there's none or it fails to load. */
export function MiniArt(props: { mini: Mini; class?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = props.mini.art;
  return (
    <span class={`mini-art ${props.class ?? ""}`}>
      {src && failed !== src ? (
        <img src={src} alt="" onError={() => setFailed(src)} />
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 18V5l11-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="17" cy="16" r="3" />
        </svg>
      )}
    </span>
  );
}

/** "Title" and "Artist · Speaker", for the tile's text lines. */
export function miniText(mini: Mini, tileName: string): { title: string; sub: string } {
  const p = mini.player;
  return { title: p.title || tileName, sub: [p.artist, tileName].filter(Boolean).join(" · ") };
}

/** A thin bar showing how far into the track it is. */
export function MiniProgress(props: { mini: Mini }) {
  const p = props.mini.player;
  const pos = livePosition(p);
  if (pos === null || !p.duration) return null;
  const pct = Math.max(0, Math.min(100, (pos / p.duration) * 100));
  return (
    <span class="mini-progress" aria-hidden="true">
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

const ICON = {
  previous: "M19 20 9 12l10-8v16zM5 19V5",
  play: "M7 4v16l13-8z",
  pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  next: "M5 4l10 8-10 8V4zM19 5v14",
};

/**
 * Previous, play/pause and next. `class` is the theme's own button-row class
 * (the row lights and thermostats use), so it looks like the rest of the tiles.
 */
export function MiniTransport(props: { mini: Mini; class: string }) {
  const { player: p, ctl, canAct } = props.mini;
  const icon = (d: string) => (
    <svg viewBox="0 0 24 24" aria-hidden="true" class="mini-icon">
      <path d={d} />
    </svg>
  );
  return (
    <div class={`${props.class} mini-transport`}>
      {p.can.previous && (
        <button type="button" aria-label="Previous" disabled={!canAct} onClick={() => run(ctl.previous())}>
          {icon(ICON.previous)}
        </button>
      )}
      <button type="button" class="mini-play" aria-label={p.playing ? "Pause" : "Play"} disabled={!canAct} onClick={() => run(ctl.playPause())}>
        {icon(p.playing ? ICON.pause : ICON.play)}
      </button>
      {p.can.next && (
        <button type="button" aria-label="Next" disabled={!canAct} onClick={() => run(ctl.next())}>
          {icon(ICON.next)}
        </button>
      )}
    </div>
  );
}
