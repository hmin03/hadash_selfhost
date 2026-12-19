import { callService, type Connection, type HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { MediaItem, MediaKind, QueueInfo, SearchResults } from "../../../shared/media.js";

/** Media player features we read (Home Assistant's MediaPlayerEntityFeature bits). */
const F = {
  PAUSE: 1,
  SEEK: 2,
  VOLUME_SET: 4,
  VOLUME_MUTE: 8,
  PREVIOUS: 16,
  NEXT: 32,
  TURN_ON: 128,
  TURN_OFF: 256,
  PLAY_MEDIA: 512,
  VOLUME_STEP: 1024,
  STOP: 4096,
  PLAY: 16384,
  SHUFFLE: 32768,
  REPEAT: 262144,
} as const;

/** Everything the media sheet shows about a player, read from Home Assistant state. */
export interface Player {
  entityId: string;
  state: string;
  unavailable: boolean;
  playing: boolean;
  /** Off or idle with nothing loaded. */
  idle: boolean;
  title: string;
  artist: string;
  album: string;
  /** The entity_picture, used as a cache key for the art. */
  picture: string | null;
  /** Seconds. */
  duration: number | null;
  /** Seconds at `positionAt`. */
  position: number | null;
  positionAt: number | null;
  /** 0–1. */
  volume: number | null;
  muted: boolean;
  shuffle: boolean | null;
  repeat: "off" | "one" | "all" | null;
  can: {
    pause: boolean;
    play: boolean;
    seek: boolean;
    volume: boolean;
    mute: boolean;
    previous: boolean;
    next: boolean;
    power: boolean;
    playMedia: boolean;
    shuffle: boolean;
    repeat: boolean;
  };
}

const OFF = new Set(["unavailable", "unknown"]);

export function readPlayer(entityId: string, entities: HassEntities): Player {
  const entity = entities[entityId];
  const a = entity?.attributes ?? {};
  const state = entity?.state ?? "unavailable";
  const f = typeof a.supported_features === "number" ? a.supported_features : 0;
  const has = (bit: number) => (f & bit) !== 0;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const positionAt = typeof a.media_position_updated_at === "string" ? Date.parse(a.media_position_updated_at) : NaN;
  const repeat = a.repeat === "one" || a.repeat === "all" || a.repeat === "off" ? a.repeat : null;
  const title = str(a.media_title);

  return {
    entityId,
    state,
    unavailable: OFF.has(state),
    playing: state === "playing",
    idle: state === "off" || state === "standby" || ((state === "idle" || state === "on") && !title),
    title,
    artist: str(a.media_artist) || str(a.media_album_artist),
    album: str(a.media_album_name),
    picture: typeof a.entity_picture === "string" && a.entity_picture ? a.entity_picture : null,
    duration: num(a.media_duration),
    position: num(a.media_position),
    positionAt: Number.isFinite(positionAt) ? positionAt : null,
    volume: num(a.volume_level),
    muted: a.is_volume_muted === true,
    shuffle: typeof a.shuffle === "boolean" ? a.shuffle : null,
    repeat,
    can: {
      pause: has(F.PAUSE),
      play: has(F.PLAY),
      seek: has(F.SEEK),
      volume: has(F.VOLUME_SET),
      mute: has(F.VOLUME_MUTE),
      previous: has(F.PREVIOUS),
      next: has(F.NEXT),
      power: has(F.TURN_ON) && has(F.TURN_OFF),
      playMedia: has(F.PLAY_MEDIA),
      shuffle: has(F.SHUFFLE),
      repeat: has(F.REPEAT),
    },
  };
}

/** Where playback is now, in seconds, counting on from the last report while playing. */
export function livePosition(p: Player, now = Date.now()): number | null {
  if (p.position === null) return null;
  const elapsed = p.playing && p.positionAt !== null ? Math.max(0, (now - p.positionAt) / 1000) : 0;
  const pos = p.position + elapsed;
  return p.duration !== null ? Math.min(pos, p.duration) : pos;
}

export const nextRepeat = (r: Player["repeat"]): "off" | "one" | "all" => (r === "off" || r === null ? "all" : r === "all" ? "one" : "off");

/** The URL of the playing item's art on the display server, or null when there's none. */
export function artUrl(displayId: string, p: Player): string | null {
  if (!p.picture || p.idle) return null;
  return `/api/displays/${encodeURIComponent(displayId)}/media/art?entity=${encodeURIComponent(p.entityId)}&v=${encodeURIComponent(p.picture)}`;
}

/** How a tapped item plays: replace the queue, add it next, or add it at the end. */
export type Enqueue = "replace" | "next" | "add";

const target = (p: Player) => ({ entity_id: p.entityId });
const mp = (conn: Connection, p: Player, service: string, data?: Record<string, unknown>) =>
  callService(conn, "media_player", service, data, target(p));

export const mediaActions = {
  playPause: (conn: Connection, p: Player) => mp(conn, p, p.playing ? (p.can.pause ? "media_pause" : "media_stop") : "media_play"),
  previous: (conn: Connection, p: Player) => mp(conn, p, "media_previous_track"),
  next: (conn: Connection, p: Player) => mp(conn, p, "media_next_track"),
  seek: (conn: Connection, p: Player, seconds: number) => mp(conn, p, "media_seek", { seek_position: Math.max(0, Math.round(seconds)) }),
  setVolume: (conn: Connection, p: Player, level: number) =>
    mp(conn, p, "volume_set", { volume_level: Math.round(Math.max(0, Math.min(1, level)) * 100) / 100 }),
  mute: (conn: Connection, p: Player, muted: boolean) => mp(conn, p, "volume_mute", { is_volume_muted: muted }),
  shuffle: (conn: Connection, p: Player, on: boolean) => mp(conn, p, "shuffle_set", { shuffle: on }),
  repeat: (conn: Connection, p: Player, mode: "off" | "one" | "all") => mp(conn, p, "repeat_set", { repeat: mode }),
  power: (conn: Connection, p: Player) => mp(conn, p, p.state === "off" ? "turn_on" : "turn_off"),
  /** Play a Music Assistant item. Artists and radio start radio mode-free; MA handles each kind. */
  playItem: (conn: Connection, p: Player, item: MediaItem, enqueue: Enqueue = "replace") =>
    callService(conn, "music_assistant", "play_media", { media_id: item.uri, media_type: item.kind, enqueue }, target(p)),
  playQueueItem: (conn: Connection, p: Player, queueItemId: string) =>
    callService(conn, "music_assistant", "play_queue_item", { queue_item_id: queueItemId }, target(p)),
};

// ---- Music Assistant data from the display server ----------------------

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  const body = (await r.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!r.ok) throw Object.assign(new Error(body.error ?? `HTTP ${r.status}`), { code: body.code, status: r.status });
  return body;
}

const mediaUrl = (displayId: string, path: string, params: Record<string, string>) =>
  `/api/displays/${encodeURIComponent(displayId)}/media/${path}?${new URLSearchParams(params).toString()}`;

/** Whether a player is a Music Assistant player (null while checking). */
export function useIsMusicAssistant(displayId: string, entityId: string): boolean | null {
  const [is, setIs] = useState<boolean | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    getJson<{ musicAssistant: boolean }>(mediaUrl(displayId, "info", { entity: entityId }), ctl.signal)
      .then((r) => setIs(r.musicAssistant))
      .catch(() => !ctl.signal.aborted && setIs(false));
    return () => ctl.abort();
  }, [displayId, entityId]);
  return is;
}

interface Loaded<T> {
  data: T | null;
  loading: boolean;
  error: string;
}

function useLoad<T>(url: string | null): Loaded<T> & { reload: () => void } {
  const [state, setState] = useState<Loaded<T>>({ data: null, loading: false, error: "" });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!url) {
      setState({ data: null, loading: false, error: "" });
      return;
    }
    const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: "" }));
    getJson<T>(url, ctl.signal)
      .then((data) => setState({ data, loading: false, error: "" }))
      .catch((e: Error) => !ctl.signal.aborted && setState({ data: null, loading: false, error: e.message }));
    return () => ctl.abort();
  }, [url, n]);
  return { ...state, reload: useCallback(() => setN((x) => x + 1), []) };
}

export function useLibrary(displayId: string, entityId: string, kind: MediaKind | null, favorite: boolean) {
  return useLoad<MediaItem[]>(kind ? mediaUrl(displayId, "library", { entity: entityId, type: kind, favorite: favorite ? "1" : "0" }) : null);
}

/** Search as the user types, after a short pause. */
export function useSearch(displayId: string, entityId: string, query: string) {
  const [debounced, setDebounced] = useState(query.trim());
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 450);
    return () => clearTimeout(t);
  }, [query]);
  return useLoad<SearchResults>(debounced.length >= 2 ? mediaUrl(displayId, "search", { entity: entityId, q: debounced }) : null);
}

/** The queue, reloaded when the playing track changes. */
export function useQueue(displayId: string, entityId: string, enabled: boolean, trackKey: string) {
  const q = useLoad<QueueInfo>(enabled ? mediaUrl(displayId, "queue", { entity: entityId }) : null);
  const first = useRef(true);
  const { reload } = q;
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (enabled) reload();
  }, [trackKey, enabled, reload]);
  return q;
}
