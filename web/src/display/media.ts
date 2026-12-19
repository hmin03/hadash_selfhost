import { callService, type Connection, type HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { isMaPlayerId, type MaPlayerState, type MediaItem, type MediaKind, type QueueInfo, type SearchResults } from "../../../shared/media.js";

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
  /** Where the state comes from: a Music Assistant player, or a Home Assistant media_player. */
  source: "ma" | "ha";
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
    source: "ha",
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

/** A Music Assistant player's live state, in the shape the sheet uses. */
export function fromMaState(entityId: string, m: MaPlayerState | undefined): Player {
  const off = m?.powered === false;
  const state = !m || !m.available ? "unavailable" : off ? "off" : m.state;
  return {
    entityId,
    source: "ma",
    state,
    unavailable: state === "unavailable",
    playing: state === "playing",
    idle: state === "off" || state === "unavailable" || (state === "idle" && !m?.title),
    title: m?.title ?? "",
    artist: m?.artist ?? "",
    album: m?.album ?? "",
    picture: m?.image ?? null,
    duration: m?.duration ?? null,
    position: m?.position ?? null,
    positionAt: m?.positionAt ?? null,
    volume: m?.volume !== null && m?.volume !== undefined ? m.volume / 100 : null,
    muted: m?.muted ?? false,
    shuffle: m?.shuffle ?? null,
    repeat: m?.repeat ?? null,
    can: {
      pause: m?.can.pause ?? false,
      play: true,
      seek: m?.can.seek ?? false,
      volume: m?.can.volume ?? false,
      mute: m?.can.mute ?? false,
      previous: m?.can.nextPrevious ?? false,
      next: m?.can.nextPrevious ?? false,
      power: m?.can.power ?? false,
      playMedia: true,
      shuffle: m?.shuffle !== null && m?.shuffle !== undefined,
      repeat: m?.repeat !== null && m?.repeat !== undefined,
    },
  };
}

/** The player for a room control: Music Assistant's live state for "ma:" ids, else Home Assistant's. */
export function playerFor(entityId: string, entities: HassEntities, maPlayers: Record<string, MaPlayerState>): Player {
  return isMaPlayerId(entityId) ? fromMaState(entityId, maPlayers[entityId]) : readPlayer(entityId, entities);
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
  if (p.source === "ma") return p.picture;
  return `/api/displays/${encodeURIComponent(displayId)}/media/art?entity=${encodeURIComponent(p.entityId)}&v=${encodeURIComponent(p.picture)}`;
}

/** How a tapped item plays: replace the queue, add it next, or add it at the end. */
export type Enqueue = "replace" | "next" | "add";

/** Everything the sheet can do to a player. Each returns undefined when it can't be sent. */
export interface PlayerControls {
  playPause(): Promise<unknown> | undefined;
  previous(): Promise<unknown> | undefined;
  next(): Promise<unknown> | undefined;
  seek(seconds: number): Promise<unknown> | undefined;
  /** 0–1. */
  setVolume(level: number): Promise<unknown> | undefined;
  mute(muted: boolean): Promise<unknown> | undefined;
  shuffle(on: boolean): Promise<unknown> | undefined;
  repeat(mode: "off" | "one" | "all"): Promise<unknown> | undefined;
  power(): Promise<unknown> | undefined;
  playItem(item: MediaItem, enqueue?: Enqueue): Promise<unknown> | undefined;
  playQueueItem(queueItemId: string): Promise<unknown> | undefined;
}

/**
 * Controls for a player. A Music Assistant player is driven straight through
 * Music Assistant (via the display server, with the display's own token);
 * any other player through Home Assistant.
 */
export function playerControls(displayId: string, conn: Connection | null, p: Player, viaMusicAssistant: boolean): PlayerControls {
  const level = (v: number) => Math.max(0, Math.min(1, v));
  if (viaMusicAssistant) {
    const send = (body: Record<string, unknown>) => postCommand(displayId, p.entityId, body);
    return {
      playPause: () => send({ command: "play_pause" }),
      previous: () => send({ command: "previous" }),
      next: () => send({ command: "next" }),
      seek: (seconds) => send({ command: "seek", position: Math.max(0, Math.round(seconds)) }),
      setVolume: (v) => send({ command: "volume", level: Math.round(level(v) * 100) }),
      mute: (muted) => send({ command: "mute", muted }),
      shuffle: (enabled) => send({ command: "shuffle", enabled }),
      repeat: (mode) => send({ command: "repeat", mode }),
      power: () => send({ command: "power", powered: p.state === "off" }),
      playItem: (item, enqueue = "replace") => send({ command: "play_item", uri: item.uri, option: enqueue }),
      playQueueItem: (queueItemId) => send({ command: "play_queue_item", queueItemId }),
    };
  }
  const mp = (service: string, data?: Record<string, unknown>) =>
    conn ? callService(conn, "media_player", service, data, { entity_id: p.entityId }) : undefined;
  return {
    playPause: () => mp(p.playing ? (p.can.pause ? "media_pause" : "media_stop") : "media_play"),
    previous: () => mp("media_previous_track"),
    next: () => mp("media_next_track"),
    seek: (seconds) => mp("media_seek", { seek_position: Math.max(0, Math.round(seconds)) }),
    setVolume: (v) => mp("volume_set", { volume_level: Math.round(level(v) * 100) / 100 }),
    mute: (muted) => mp("volume_mute", { is_volume_muted: muted }),
    shuffle: (on) => mp("shuffle_set", { shuffle: on }),
    repeat: (mode) => mp("repeat_set", { repeat: mode }),
    power: () => mp(p.state === "off" ? "turn_on" : "turn_off"),
    playItem: () => undefined,
    playQueueItem: () => undefined,
  };
}

async function postCommand(displayId: string, entityId: string, body: Record<string, unknown>): Promise<unknown> {
  const r = await fetch(`/api/displays/${encodeURIComponent(displayId)}/media/command`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, entity: entityId }),
  });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  return r.json();
}

// ---- Music Assistant data from the display server ----------------------

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  const body = (await r.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!r.ok) throw Object.assign(new Error(body.error ?? `HTTP ${r.status}`), { code: body.code, status: r.status });
  return body;
}

const mediaUrl = (displayId: string, path: string, params: Record<string, string>) =>
  `/api/displays/${encodeURIComponent(displayId)}/media/${path}?${new URLSearchParams(params).toString()}`;

/**
 * Live state of the display's Music Assistant players, pushed by the server.
 * Reconnects when the list of players changes and after a dropped connection.
 */
export function useMaPlayers(displayId: string, ids: string[]): Record<string, MaPlayerState> {
  const [players, setPlayers] = useState<Record<string, MaPlayerState>>({});
  const key = ids.filter(isMaPlayerId).join("\n");
  useEffect(() => {
    if (!key) {
      setPlayers({});
      return;
    }
    // EventSource retries on its own after a drop.
    const es = new EventSource(`/api/displays/${encodeURIComponent(displayId)}/media/players`);
    es.onmessage = (e) => {
      try {
        setPlayers(JSON.parse(e.data as string) as Record<string, MaPlayerState>);
      } catch {
        /* ignore a bad frame */
      }
    };
    return () => es.close();
  }, [displayId, key]);
  return players;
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
