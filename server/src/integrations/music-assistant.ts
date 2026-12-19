import { createHash, randomUUID } from "node:crypto";
import WebSocket from "ws";
import type { MediaItem, MediaKind, QueueEntry, QueueInfo, SearchResults } from "../../../shared/media.js";
import { isMaPlayerId, isMediaKind, MA_PREFIX, maPlayerId, type MaPlayerChoice, type MaPlayerState } from "../../../shared/media.js";
import { HaError } from "../ha/client.js";

/**
 * Music Assistant, spoken to directly over its own WebSocket API. Each
 * display has its own long-lived token from Music Assistant's settings, so
 * each tablet shows up in Music Assistant as its own user and its token can
 * be revoked on its own. The server keeps one connection per display open
 * while it's used; tokens never reach the tablets.
 */

export interface MaConnectionSettings {
  url: string;
  token: string;
}

interface HaConn {
  url: string;
  token: string;
}

export class MaError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

export class NotMusicAssistantError extends Error {
  constructor(entityId: string) {
    super(`${entityId} is not a Music Assistant player`);
  }
}

export interface MaEvent {
  event: string;
  object_id: string | null;
  data: unknown;
}

export interface MaServerInfo {
  server_id: string;
  server_version: string;
  schema_version: number;
  name?: string | null;
}

/** Schema 28 (Music Assistant 2.7) added users and tokens; from there every connection must authenticate. */
const AUTH_SCHEMA = 28;
const CONNECT_TIMEOUT_MS = 10_000;
const COMMAND_TIMEOUT_MS = 20_000;
/** Close a connection after this long without a command. */
const IDLE_MS = 5 * 60_000;

/** Music Assistant's WebSocket URL for a base URL, e.g. http://ma:8095 -> ws://ma:8095/ws. */
export function maWebSocketUrl(baseUrl: string): string {
  const u = new URL(baseUrl);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  const p = u.pathname.replace(/\/+$/, "");
  u.pathname = p.endsWith("/ws") ? p : `${p}/ws`;
  u.search = "";
  u.hash = "";
  return u.toString();
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  partial: unknown[] | null;
  timer: NodeJS.Timeout;
}

/**
 * One authenticated connection to a Music Assistant server. Commands open
 * it on demand; it closes after a while without use, and reconnects when the
 * URL or token changes.
 */
export class MaClient {
  private ws: WebSocket | null = null;
  private ready: Promise<MaServerInfo> | null = null;
  private pending = new Map<string, Pending>();
  private idleTimer: NodeJS.Timeout | null = null;
  private connectedWith = "";
  private keepAlive = false;

  constructor(
    private readonly settings: () => MaConnectionSettings,
    private readonly log?: (msg: string) => void,
    private readonly hooks: {
      /** A pushed event: player_updated, queue_updated and so on. */
      onEvent?: (event: MaEvent) => void;
      /** Authenticated and ready for commands. */
      onConnected?: () => void;
      /** The connection dropped or was closed. */
      onClosed?: () => void;
    } = {},
  ) {}

  /** While on, the connection stays open without commands (someone is watching live state). */
  setKeepAlive(on: boolean) {
    this.keepAlive = on;
    if (!on) this.touch();
  }

  configured(): boolean {
    const s = this.settings();
    return Boolean(s.url && s.token);
  }

  /** Server info, connecting first if needed. */
  info(): Promise<MaServerInfo> {
    return this.connect();
  }

  async command<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.connect();
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new MaError("Not connected to Music Assistant", "closed");
    this.touch();
    return this.send<T>(ws, command, args);
  }

  close(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    const ws = this.ws;
    this.ws = null;
    this.ready = null;
    if (ws) {
      ws.removeAllListeners();
      ws.on("error", () => {});
      ws.terminate();
      this.hooks.onClosed?.();
    }
    this.failAll(new MaError("Music Assistant connection closed", "closed"));
  }

  private touch() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => !this.keepAlive && this.close(), IDLE_MS);
    this.idleTimer.unref?.();
  }

  private failAll(err: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  private send<T>(ws: WebSocket, command: string, args: Record<string, unknown>): Promise<T> {
    const message_id = randomUUID().replace(/-/g, "");
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message_id);
        reject(new MaError(`Music Assistant didn't answer ${command}`, "timeout"));
      }, COMMAND_TIMEOUT_MS);
      this.pending.set(message_id, { resolve: resolve as (v: unknown) => void, reject, partial: null, timer });
      ws.send(JSON.stringify({ message_id, command, args }));
    });
  }

  private onMessage(raw: string) {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof msg.event === "string") {
      this.hooks.onEvent?.({ event: msg.event, object_id: typeof msg.object_id === "string" ? msg.object_id : null, data: msg.data });
      return;
    }
    const id = typeof msg.message_id === "string" ? msg.message_id : null;
    const p = id ? this.pending.get(id) : undefined;
    if (!id || !p) return; // events, and answers nobody waits for any more
    if ("error_code" in msg) {
      clearTimeout(p.timer);
      this.pending.delete(id);
      const details = typeof msg.details === "string" && msg.details ? msg.details : `error ${String(msg.error_code)}`;
      p.reject(new MaError(details, String(msg.error_code)));
      return;
    }
    // Long listings arrive in chunks marked partial, then a last chunk.
    if (msg.partial === true && Array.isArray(msg.result)) {
      (p.partial ??= []).push(...msg.result);
      return;
    }
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve(p.partial ? [...p.partial, ...(Array.isArray(msg.result) ? msg.result : [])] : msg.result);
  }

  private connect(): Promise<MaServerInfo> {
    const { url, token } = this.settings();
    if (!url || !token) return Promise.reject(new MaError("Music Assistant is not set up for this display", "not_configured"));
    const key = `${url}\n${token}`;
    if (this.ready && this.connectedWith === key && this.ws && this.ws.readyState <= WebSocket.OPEN) return this.ready;
    this.close();
    this.connectedWith = key;

    let wsUrl: string;
    try {
      wsUrl = maWebSocketUrl(url);
    } catch {
      return Promise.reject(new MaError("The Music Assistant URL is not valid", "bad_url"));
    }
    const ws = new WebSocket(wsUrl);
    this.ws = ws;
    const ready = new Promise<MaServerInfo>((resolve, reject) => {
      let gotInfo = false;
      let settled = false;
      const timer = setTimeout(() => fail(new MaError("Timed out connecting to Music Assistant", "timeout")), CONNECT_TIMEOUT_MS);
      const done = (info: MaServerInfo) => {
        settled = true;
        clearTimeout(timer);
        this.log?.(`Connected to Music Assistant ${info.server_version}`);
        resolve(info);
        this.hooks.onConnected?.();
      };
      const fail = (err: Error) => {
        clearTimeout(timer);
        if (this.ws === ws) this.close();
        if (!settled) {
          settled = true;
          reject(err);
        }
      };
      ws.on("error", (err) => fail(new MaError(`Could not reach Music Assistant: ${err.message}`, "unreachable")));
      ws.on("close", () => {
        if (this.ws === ws) {
          this.ws = null;
          this.ready = null;
          this.failAll(new MaError("Music Assistant closed the connection", "closed"));
          this.hooks.onClosed?.();
        }
        fail(new MaError("Music Assistant closed the connection", "closed"));
      });
      ws.on("message", (data) => {
        const raw = data.toString();
        if (gotInfo) return this.onMessage(raw);
        // The first message is the server info.
        let info: MaServerInfo;
        try {
          info = JSON.parse(raw);
        } catch {
          return fail(new MaError("Music Assistant sent something unexpected", "bad_response"));
        }
        if (typeof info?.schema_version !== "number") return fail(new MaError("That doesn't look like a Music Assistant server", "bad_response"));
        gotInfo = true;
        if (info.schema_version < AUTH_SCHEMA) return done(info);
        this.send<unknown>(ws, "auth", { token })
          .then((result) => {
            if (!result) throw new MaError("Music Assistant rejected the token", "auth_invalid");
            done(info);
          })
          .catch((err: Error) =>
            fail(err instanceof MaError && err.code === "auth_invalid" ? err : new MaError(`Music Assistant rejected the token: ${err.message}`, "auth_invalid")),
          );
      });
    });
    this.ready = ready;
    this.touch();
    ready.catch(() => {});
    return ready;
  }
}

// ---- Images ----------------------------------------------------------------

const MAX_IMAGES = 4000;

/**
 * Library, search and queue images, served to displays by key. Only URLs
 * that Music Assistant returned get a key, so the image route can't be used
 * to fetch anything else.
 */
export class ImageRegistry {
  private images = new Map<string, string>();

  constructor(private readonly urlFor: (key: string) => string) {}

  add(src: string | null): string | null {
    if (!src) return null;
    const key = createHash("sha256").update(src).digest("base64url").slice(0, 22);
    if (this.images.has(key)) this.images.delete(key);
    this.images.set(key, src);
    if (this.images.size > MAX_IMAGES) this.images.delete(this.images.keys().next().value!);
    return this.urlFor(key);
  }

  get(key: string): string | undefined {
    return this.images.get(key);
  }
}

// ---- Music Assistant data, trimmed for the displays ------------------------

interface RawImage {
  type?: unknown;
  path?: unknown;
  provider?: unknown;
  remotely_accessible?: unknown;
  proxy_id?: unknown;
}

interface RawItem {
  media_type?: unknown;
  uri?: unknown;
  name?: unknown;
  version?: unknown;
  favorite?: unknown;
  image?: RawImage | null;
  metadata?: { images?: RawImage[] | null } | null;
  artists?: RawItem[];
  album?: RawItem | null;
}

interface RawQueueItem {
  queue_item_id?: unknown;
  name?: unknown;
  duration?: unknown;
  image?: RawImage | null;
  media_item?: RawItem | null;
}

interface RawQueue {
  queue_id?: unknown;
  shuffle_enabled?: unknown;
  repeat_mode?: unknown;
  current_index?: unknown;
  items?: unknown;
}

interface RawMedia {
  title?: unknown;
  artist?: unknown;
  album?: unknown;
  image_url?: unknown;
  duration?: unknown;
  elapsed_time?: unknown;
  elapsed_time_last_updated?: unknown;
}

interface RawPlayer {
  player_id?: unknown;
  name?: unknown;
  display_name?: unknown;
  available?: unknown;
  enabled?: unknown;
  hide_in_ui?: unknown;
  powered?: unknown;
  playback_state?: unknown;
  state?: unknown;
  volume_level?: unknown;
  volume_muted?: unknown;
  supported_features?: unknown;
  active_source?: unknown;
  elapsed_time?: unknown;
  elapsed_time_last_updated?: unknown;
  current_media?: RawMedia | null;
}

/** Library listing commands, by kind. */
const LIBRARY_COMMAND: Partial<Record<MediaKind, string>> = {
  track: "music/tracks/library_items",
  album: "music/albums/library_items",
  artist: "music/artists/library_items",
  playlist: "music/playlists/library_items",
  radio: "music/radios/library_items",
};

const THUMB_SIZE = 300;

/** What a display can ask a Music Assistant player to do. */
export type PlayerCommand =
  | { command: "play_pause" | "next" | "previous" }
  | { command: "seek"; position: number }
  | { command: "volume"; level: number }
  | { command: "mute"; muted: boolean }
  | { command: "power"; powered: boolean }
  | { command: "shuffle"; enabled: boolean }
  | { command: "repeat"; mode: "off" | "one" | "all" }
  | { command: "play_item"; uri: string; option: "play" | "replace" | "next" | "add" }
  | { command: "play_queue_item"; queueItemId: string };

/** Check a display's command body. Returns null when it isn't a command. */
export function parsePlayerCommand(body: unknown): PlayerCommand | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  switch (b.command) {
    case "play_pause":
    case "next":
    case "previous":
      return { command: b.command };
    case "seek":
      return typeof b.position === "number" && b.position >= 0 ? { command: "seek", position: Math.round(b.position) } : null;
    case "volume":
      return typeof b.level === "number" && b.level >= 0 && b.level <= 100 ? { command: "volume", level: Math.round(b.level) } : null;
    case "mute":
      return typeof b.muted === "boolean" ? { command: "mute", muted: b.muted } : null;
    case "power":
      return typeof b.powered === "boolean" ? { command: "power", powered: b.powered } : null;
    case "shuffle":
      return typeof b.enabled === "boolean" ? { command: "shuffle", enabled: b.enabled } : null;
    case "repeat":
      return b.mode === "off" || b.mode === "one" || b.mode === "all" ? { command: "repeat", mode: b.mode } : null;
    case "play_item":
      return typeof b.uri === "string" && b.uri.length > 0 && b.uri.length < 2000 && (b.option === "play" || b.option === "replace" || b.option === "next" || b.option === "add")
        ? { command: "play_item", uri: b.uri, option: b.option }
        : null;
    case "play_queue_item":
      return typeof b.queueItemId === "string" && b.queueItemId.length > 0 && b.queueItemId.length < 200
        ? { command: "play_queue_item", queueItemId: b.queueItemId }
        : null;
    default:
      return null;
  }
}

const playerName = (p: RawPlayer) => (typeof p.name === "string" && p.name) || (typeof p.display_name === "string" && p.display_name) || String(p.player_id);
const numOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Music Assistant for one display: lists its players, pushes their live
 * state, reads the library, search and queue, and sends commands, all with
 * the display's own token.
 */
export class MusicAssistant {
  private players = new Map<string, RawPlayer>();
  private queues = new Map<string, RawQueue & { current_item?: RawQueueItem | null }>();
  private listeners = new Set<() => void>();
  private loaded = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pushTimer: NodeJS.Timeout | null = null;
  readonly client: MaClient;

  constructor(
    settings: () => MaConnectionSettings,
    private readonly images: ImageRegistry,
    private readonly log?: (msg: string) => void,
  ) {
    this.maUrl = () => settings().url;
    this.client = new MaClient(settings, log, {
      onEvent: (e) => this.onEvent(e),
      onConnected: () => {
        if (this.listeners.size) void this.load();
      },
      onClosed: () => {
        this.loaded = false;
        if (this.listeners.size) this.scheduleReconnect();
      },
    });
  }

  private readonly maUrl: () => string;

  /** All players, for the admin's picker. */
  async choices(): Promise<MaPlayerChoice[]> {
    const all = (await this.client.command<RawPlayer[]>("players/all")) ?? [];
    return all
      .filter((p) => typeof p.player_id === "string" && p.enabled !== false)
      .map((p) => ({ id: `${MA_PREFIX}${String(p.player_id)}`, name: playerName(p), available: p.available !== false }))
      .sort((x, y) => x.name.localeCompare(y.name));
  }

  /**
   * Follow live player state. The listener is called (coalesced) whenever a
   * player or queue changes; read the state with states(). Returns the
   * unsubscribe function.
   */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    this.client.setKeepAlive(true);
    if (this.loaded) fn();
    else void this.load();
    return () => {
      this.listeners.delete(fn);
      if (!this.listeners.size) {
        this.client.setKeepAlive(false);
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    };
  }

  /** Live state for the given room control ids ("ma:<player id>"). */
  states(ids: string[]): Record<string, MaPlayerState> {
    const out: Record<string, MaPlayerState> = {};
    for (const id of ids) {
      if (!isMaPlayerId(id)) continue;
      const p = this.players.get(maPlayerId(id));
      out[id] = p ? this.playerState(id, p) : missingPlayer(id);
    }
    return out;
  }

  private async load() {
    try {
      const [players, queues] = await Promise.all([
        this.client.command<RawPlayer[]>("players/all"),
        this.client.command<RawQueue[]>("player_queues/all"),
      ]);
      this.players = new Map((players ?? []).filter((p) => typeof p.player_id === "string").map((p) => [p.player_id as string, p]));
      this.queues = new Map((queues ?? []).filter((q) => typeof q.queue_id === "string").map((q) => [q.queue_id as string, q]));
      this.loaded = true;
      this.push();
    } catch (err) {
      this.log?.(`Music Assistant state failed to load: ${(err as Error).message}`);
      if (this.listeners.size) this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.reconnectTimer || !this.client.configured()) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.listeners.size) void this.load();
    }, 5000);
    this.reconnectTimer.unref?.();
  }

  private onEvent(e: MaEvent) {
    const data = e.data as Record<string, unknown> | null;
    switch (e.event) {
      case "player_added":
      case "player_updated":
        if (data && typeof data.player_id === "string") this.players.set(data.player_id, data as RawPlayer);
        break;
      case "player_removed":
        if (e.object_id) this.players.delete(e.object_id);
        break;
      case "queue_added":
      case "queue_updated":
        if (data && typeof data.queue_id === "string") this.queues.set(data.queue_id, data as RawQueue);
        break;
      case "queue_time_updated": {
        const q = e.object_id ? this.queues.get(e.object_id) : undefined;
        if (q && typeof e.data === "number") Object.assign(q, { elapsed_time: e.data, elapsed_time_last_updated: Date.now() / 1000 });
        break;
      }
      default:
        return;
    }
    if (this.loaded) this.push();
  }

  /** Tell listeners, at most every 250 ms. */
  private push() {
    if (this.pushTimer) return;
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null;
      for (const fn of this.listeners) fn();
    }, 250);
  }

  private playerState(id: string, p: RawPlayer): MaPlayerState {
    const features = new Set(Array.isArray(p.supported_features) ? p.supported_features.filter((f): f is string => typeof f === "string") : []);
    const raw = (typeof p.playback_state === "string" ? p.playback_state : typeof p.state === "string" ? p.state : "idle") as string;
    const state = raw === "playing" || raw === "paused" ? raw : "idle";
    const m = p.current_media ?? null;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const queue = typeof p.active_source === "string" ? this.queues.get(p.active_source) : this.queues.get(String(p.player_id));
    const elapsed = numOrNull(m?.elapsed_time) ?? numOrNull(p.elapsed_time);
    const elapsedAt = numOrNull(m?.elapsed_time_last_updated) ?? numOrNull(p.elapsed_time_last_updated);
    const image = typeof m?.image_url === "string" && /^https?:\/\//i.test(m.image_url) ? m.image_url : null;
    return {
      id,
      name: playerName(p),
      available: p.available !== false,
      powered: typeof p.powered === "boolean" ? p.powered : null,
      state,
      title: str(m?.title),
      artist: str(m?.artist),
      album: str(m?.album),
      image: this.images.add(image),
      duration: numOrNull(m?.duration),
      position: elapsed,
      positionAt: elapsedAt !== null ? Math.round(elapsedAt * 1000) : null,
      volume: numOrNull(p.volume_level),
      muted: p.volume_muted === true,
      shuffle: queue ? queue.shuffle_enabled === true : null,
      repeat: queue ? (queue.repeat_mode === "one" || queue.repeat_mode === "all" ? queue.repeat_mode : "off") : null,
      can: {
        pause: features.has("pause"),
        seek: features.has("seek"),
        volume: features.has("volume_set"),
        mute: features.has("volume_mute"),
        nextPrevious: features.has("next_previous") || Boolean(queue),
        power: features.has("power"),
      },
    };
  }

  private playerOrThrow(id: string): string {
    if (!isMaPlayerId(id)) throw new NotMusicAssistantError(id);
    return maPlayerId(id);
  }

  private async activeQueue(playerId: string): Promise<RawQueue | null> {
    return (await this.client.command<RawQueue | null>("player_queues/get_active_queue", { player_id: playerId })) ?? null;
  }

  private async queueId(playerId: string): Promise<string> {
    const q = await this.activeQueue(playerId);
    return typeof q?.queue_id === "string" ? q.queue_id : playerId;
  }

  async library(entityId: string, kind: MediaKind, opts: { favorite?: boolean; search?: string; limit?: number; offset?: number } = {}): Promise<MediaItem[]> {
    this.playerOrThrow(entityId);
    const command = LIBRARY_COMMAND[kind];
    if (!command) return [];
    const args: Record<string, unknown> = {
      limit: clamp(opts.limit ?? 100, 1, 500),
      offset: Math.max(0, Math.floor(opts.offset ?? 0)),
      order_by: kind === "track" ? "timestamp_added_desc" : "sort_name",
    };
    if (opts.favorite) args.favorite = true;
    if (opts.search?.trim()) args.search = opts.search.trim();
    return this.items(await this.client.command<RawItem[]>(command, args));
  }

  async search(entityId: string, query: string, limit = 8): Promise<SearchResults> {
    this.playerOrThrow(entityId);
    const res =
      (await this.client.command<Record<string, RawItem[] | undefined>>("music/search", {
        search_query: query,
        media_types: ["track", "album", "artist", "playlist", "radio"],
        limit: clamp(limit, 1, 25),
      })) ?? {};
    return {
      tracks: this.items(res.tracks),
      albums: this.items(res.albums),
      artists: this.items(res.artists),
      playlists: this.items(res.playlists),
      radio: this.items(res.radio),
    };
  }

  /** The player's queue from the playing item on. */
  async queue(entityId: string, limit = 30): Promise<QueueInfo> {
    const playerId = this.playerOrThrow(entityId);
    const q = await this.activeQueue(playerId);
    if (!q || typeof q.queue_id !== "string") return { shuffle: false, repeat: "off", currentIndex: null, items: [], total: 0 };
    const currentIndex = typeof q.current_index === "number" ? q.current_index : null;
    const raw =
      (await this.client.command<RawQueueItem[]>("player_queues/items", { queue_id: q.queue_id, limit: clamp(limit, 1, 100), offset: currentIndex ?? 0 })) ?? [];
    const repeat = q.repeat_mode === "one" || q.repeat_mode === "all" ? q.repeat_mode : "off";
    return {
      shuffle: q.shuffle_enabled === true,
      repeat,
      currentIndex,
      items: raw.map((i) => this.queueEntry(i)).filter((i): i is QueueEntry => i !== null),
      total: typeof q.items === "number" ? q.items : raw.length,
    };
  }

  async run(entityId: string, cmd: PlayerCommand): Promise<void> {
    const player_id = this.playerOrThrow(entityId);
    const c = this.client;
    if (cmd.command === "volume") return void (await c.command("players/cmd/volume_set", { player_id, volume_level: cmd.level }));
    if (cmd.command === "mute") return void (await c.command("players/cmd/volume_mute", { player_id, muted: cmd.muted }));
    if (cmd.command === "power") return void (await c.command("players/cmd/power", { player_id, powered: cmd.powered }));
    const queue_id = await this.queueId(player_id);
    switch (cmd.command) {
      case "play_pause":
        return void (await c.command("player_queues/play_pause", { queue_id }));
      case "next":
        return void (await c.command("player_queues/next", { queue_id }));
      case "previous":
        return void (await c.command("player_queues/previous", { queue_id }));
      case "seek":
        return void (await c.command("player_queues/seek", { queue_id, position: cmd.position }));
      case "shuffle":
        return void (await c.command("player_queues/shuffle", { queue_id, shuffle_enabled: cmd.enabled }));
      case "repeat":
        return void (await c.command("player_queues/repeat", { queue_id, repeat_mode: cmd.mode }));
      case "play_item":
        return void (await c.command("player_queues/play_media", { queue_id, media: [cmd.uri], option: cmd.option }));
      case "play_queue_item":
        return void (await c.command("player_queues/play_index", { queue_id, index: cmd.queueItemId }));
    }
  }

  /** Where an image can be fetched: its own URL when public, else Music Assistant's image proxy. */
  private imageSrc(img: RawImage | null | undefined): string | null {
    if (!img || typeof img.path !== "string" || !img.path) return null;
    if (img.remotely_accessible === true) return /^https?:\/\//i.test(img.path) ? img.path : null;
    const base = this.maUrl().replace(/\/+$/, "");
    if (!base) return null;
    if (typeof img.proxy_id === "string" && img.proxy_id) return `${base}/imageproxy/${encodeURIComponent(img.proxy_id)}?size=${THUMB_SIZE}`;
    const provider = typeof img.provider === "string" ? img.provider : "";
    return `${base}/imageproxy?path=${encodeURIComponent(encodeURIComponent(img.path))}&provider=${encodeURIComponent(provider)}&size=${THUMB_SIZE}`;
  }

  private itemImage(raw: RawItem | null | undefined): string | null {
    if (!raw) return null;
    const images = raw.metadata?.images ?? [];
    const thumb = images.find((i) => i?.type === "thumb") ?? images[0];
    return this.imageSrc(raw.image) ?? this.imageSrc(thumb);
  }

  private item(raw: RawItem | null | undefined): MediaItem | null {
    if (!raw || typeof raw.uri !== "string" || typeof raw.name !== "string" || !isMediaKind(raw.media_type)) return null;
    const artists = (raw.artists ?? []).map((a) => (typeof a?.name === "string" ? a.name : "")).filter(Boolean);
    let subtitle = artists.join(", ");
    if (raw.media_type === "track" && typeof raw.album?.name === "string" && raw.album.name) {
      subtitle = subtitle ? `${subtitle} · ${raw.album.name}` : raw.album.name;
    }
    const version = typeof raw.version === "string" && raw.version ? ` (${raw.version})` : "";
    return {
      uri: raw.uri,
      kind: raw.media_type,
      name: raw.name + version,
      subtitle,
      image: this.images.add(this.itemImage(raw) ?? this.itemImage(raw.album)),
      favorite: raw.favorite === true,
    };
  }

  private items(list: RawItem[] | null | undefined): MediaItem[] {
    return (Array.isArray(list) ? list : []).map((i) => this.item(i)).filter((i): i is MediaItem => i !== null);
  }

  private queueEntry(raw: RawQueueItem): QueueEntry | null {
    if (typeof raw.queue_item_id !== "string") return null;
    const media = this.item(raw.media_item);
    return {
      queueItemId: raw.queue_item_id,
      name: media?.name ?? (typeof raw.name === "string" ? raw.name : ""),
      subtitle: media?.subtitle.split(" · ")[0] ?? "",
      image: this.images.add(this.imageSrc(raw.image)) ?? media?.image ?? null,
      duration: typeof raw.duration === "number" ? Math.round(raw.duration) : null,
    };
  }
}

function missingPlayer(id: string): MaPlayerState {
  return {
    id,
    name: maPlayerId(id),
    available: false,
    powered: null,
    state: "idle",
    title: "",
    artist: "",
    album: "",
    image: null,
    duration: null,
    position: null,
    positionAt: null,
    volume: null,
    muted: false,
    shuffle: null,
    repeat: null,
    can: { pause: false, seek: false, volume: false, mute: false, nextPrevious: false, power: false },
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : lo)));

/** Check a Music Assistant URL and token for the admin page. */
export async function testMusicAssistant(settings: MaConnectionSettings): Promise<string> {
  const client = new MaClient(() => settings);
  try {
    const info = await client.info();
    const players = (await client.command<RawPlayer[]>("players/all")) ?? [];
    return `Connected to ${info.name || "Music Assistant"} ${info.server_version}. ${players.length} players.`;
  } finally {
    client.close();
  }
}

/**
 * The cover art Home Assistant shows for a player. entity_picture is either
 * an HA path (the media_player_proxy, which needs the HA token) or a remote URL.
 */
export async function fetchPlayerArt(ha: HaConn, entityId: string): Promise<{ type: string; body: Buffer } | null> {
  if (!ha.url || !ha.token) throw new HaError("Home Assistant is not configured", "not_configured");
  const base = ha.url.replace(/\/+$/, "");
  const auth = { Authorization: `Bearer ${ha.token}` };
  const stateRes = await fetch(`${base}/api/states/${encodeURIComponent(entityId)}`, { headers: auth, signal: AbortSignal.timeout(8000) });
  if (!stateRes.ok) return null;
  const state = (await stateRes.json()) as { attributes?: { entity_picture?: unknown } };
  const pic = state.attributes?.entity_picture;
  if (typeof pic !== "string" || !pic) return null;
  const isHaPath = pic.startsWith("/");
  if (!isHaPath && !/^https?:\/\//i.test(pic)) return null;
  const res = await fetch(isHaPath ? `${base}${pic}` : pic, { headers: isHaPath ? auth : {}, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  return { type: res.headers.get("content-type") ?? "image/jpeg", body: Buffer.from(await res.arrayBuffer()) };
}

/** Fetch an image Music Assistant pointed us at. */
export async function fetchImage(src: string): Promise<{ type: string; body: Buffer } | null> {
  const res = await fetch(src, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return null;
  const type = res.headers.get("content-type") ?? "image/jpeg";
  if (!type.startsWith("image/")) return null;
  return { type, body: Buffer.from(await res.arrayBuffer()) };
}
