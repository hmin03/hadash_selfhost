import { createHash } from "node:crypto";
import type { MediaItem, MediaKind, QueueEntry, QueueInfo, SearchResults } from "../../../shared/media.js";
import { isMediaKind } from "../../../shared/media.js";
import { haCommands, HaError } from "../ha/client.js";

/**
 * Music Assistant through Home Assistant's music_assistant actions.
 *
 * search and get_library need the Music Assistant config entry rather than
 * an entity, which the display proxy won't forward. So the server looks up
 * the entry from the player's registry entry and calls them itself; displays
 * only name a media player that's configured for them.
 */

interface HaConn {
  url: string;
  token: string;
}

interface RawItem {
  media_type?: unknown;
  uri?: unknown;
  name?: unknown;
  version?: unknown;
  image?: unknown;
  favorite?: unknown;
  artists?: RawItem[];
  album?: RawItem;
}

interface RawQueueItem {
  queue_item_id?: unknown;
  name?: unknown;
  duration?: unknown;
  media_item?: RawItem | null;
}

interface RawQueue {
  shuffle_enabled?: unknown;
  repeat_mode?: unknown;
  current_index?: unknown;
  items?: unknown;
  queue_items?: RawQueueItem[];
}

export class NotMusicAssistantError extends Error {
  constructor(entityId: string) {
    super(`${entityId} is not a Music Assistant player`);
  }
}

const ENTRY_TTL_MS = 10 * 60_000;
const MAX_IMAGES = 4000;

export class MusicAssistant {
  private entries = new Map<string, { entryId: string | null; at: number }>();
  /** Image key -> source URL. Only URLs Music Assistant gave us can be fetched. */
  private images = new Map<string, string>();

  constructor(
    private readonly ha: () => HaConn,
    /** Builds the display-facing URL for an image key. */
    private readonly imageUrl: (key: string) => string,
  ) {}

  /** The Music Assistant config entry behind a player, or null for other players. */
  async configEntry(entityId: string): Promise<string | null> {
    const cached = this.entries.get(entityId);
    if (cached && Date.now() - cached.at < ENTRY_TTL_MS) return cached.entryId;
    const { url, token } = this.ha();
    let entryId: string | null = null;
    try {
      const { results } = await haCommands<[{ platform?: string; config_entry_id?: string | null }]>(url, token, [
        { type: "config/entity_registry/get", entity_id: entityId },
      ]);
      const reg = results[0];
      entryId = reg?.platform === "music_assistant" && reg.config_entry_id ? reg.config_entry_id : null;
    } catch (err) {
      // An entity without a unique id has no registry entry, so it can't be a Music Assistant player.
      if (!(err instanceof HaError && err.code === "not_found")) throw err;
    }
    this.entries.set(entityId, { entryId, at: Date.now() });
    return entryId;
  }

  private async entryOrThrow(entityId: string): Promise<string> {
    const entry = await this.configEntry(entityId);
    if (!entry) throw new NotMusicAssistantError(entityId);
    return entry;
  }

  private async action<T>(service: string, data: Record<string, unknown>, target?: Record<string, unknown>): Promise<T> {
    const { url, token } = this.ha();
    const { results } = await haCommands<[{ response?: T }]>(
      url,
      token,
      [{ type: "call_service", domain: "music_assistant", service, service_data: data, ...(target ? { target } : {}), return_response: true }],
      20_000,
    );
    return (results[0]?.response ?? {}) as T;
  }

  async library(entityId: string, kind: MediaKind, opts: { favorite?: boolean; search?: string; limit?: number; offset?: number } = {}): Promise<MediaItem[]> {
    const entry = await this.entryOrThrow(entityId);
    const data: Record<string, unknown> = {
      config_entry_id: entry,
      media_type: kind,
      limit: clamp(opts.limit ?? 50, 1, 200),
      offset: Math.max(0, Math.floor(opts.offset ?? 0)),
      order_by: kind === "track" ? "timestamp_added_desc" : "name",
    };
    if (opts.favorite) data.favorite = true;
    if (opts.search?.trim()) data.search = opts.search.trim();
    const res = await this.action<{ items?: RawItem[] }>("get_library", data);
    return this.items(res.items);
  }

  async search(entityId: string, query: string, limit = 8): Promise<SearchResults> {
    const entry = await this.entryOrThrow(entityId);
    const res = await this.action<Record<string, RawItem[] | undefined>>("search", {
      config_entry_id: entry,
      name: query,
      media_type: ["track", "album", "artist", "playlist", "radio"],
      limit: clamp(limit, 1, 25),
    });
    return {
      tracks: this.items(res.tracks),
      albums: this.items(res.albums),
      artists: this.items(res.artists),
      playlists: this.items(res.playlists),
      radio: this.items(res.radio),
    };
  }

  /**
   * The player's queue from the playing item on. get_queue returns no items
   * unless asked for a window, so this reads the queue's position first, then
   * the window from there. Older Home Assistant versions don't offer the
   * window; the queue then comes back without items.
   */
  async queue(entityId: string, limit = 30): Promise<QueueInfo> {
    await this.entryOrThrow(entityId);
    const target = { entity_id: entityId };
    const pick = (res: Record<string, RawQueue | undefined>) => res[entityId] ?? Object.values(res)[0] ?? {};
    let q: RawQueue;
    try {
      q = pick(await this.action<Record<string, RawQueue | undefined>>("get_queue", {}, target));
    } catch (err) {
      // No active queue: nothing has been played on this player yet.
      if (err instanceof HaError) return { shuffle: false, repeat: "off", currentIndex: null, items: [], total: 0 };
      throw err;
    }
    const currentIndex = typeof q.current_index === "number" ? q.current_index : null;
    let raw: RawQueueItem[] = [];
    try {
      const windowed = pick(
        await this.action<Record<string, RawQueue | undefined>>("get_queue", { limit: clamp(limit, 1, 100), offset: currentIndex ?? 0 }, target),
      );
      raw = windowed.queue_items ?? [];
    } catch (err) {
      if (!(err instanceof HaError)) throw err;
    }
    const repeat = q.repeat_mode === "one" || q.repeat_mode === "all" ? q.repeat_mode : "off";
    return {
      shuffle: q.shuffle_enabled === true,
      repeat,
      currentIndex,
      items: raw.map((i) => this.queueEntry(i)).filter((i): i is QueueEntry => i !== null),
      total: typeof q.items === "number" ? q.items : raw.length,
    };
  }

  /** The source URL for an image key handed out in a response. */
  imageSource(key: string): string | undefined {
    return this.images.get(key);
  }

  private image(src: unknown): string | null {
    if (typeof src !== "string" || !/^https?:\/\//i.test(src)) return null;
    const key = createHash("sha256").update(src).digest("base64url").slice(0, 22);
    if (this.images.has(key)) this.images.delete(key);
    this.images.set(key, src);
    if (this.images.size > MAX_IMAGES) this.images.delete(this.images.keys().next().value!);
    return this.imageUrl(key);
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
      image: this.image(raw.image) ?? this.image(raw.album?.image),
      favorite: raw.favorite === true,
    };
  }

  private items(list: RawItem[] | undefined): MediaItem[] {
    return (Array.isArray(list) ? list : []).map((i) => this.item(i)).filter((i): i is MediaItem => i !== null);
  }

  private queueEntry(raw: RawQueueItem): QueueEntry | null {
    if (typeof raw.queue_item_id !== "string") return null;
    const media = this.item(raw.media_item ?? undefined);
    return {
      queueItemId: raw.queue_item_id,
      name: media?.name ?? (typeof raw.name === "string" ? raw.name : ""),
      subtitle: media?.subtitle.split(" · ")[0] ?? "",
      image: media?.image ?? null,
      duration: typeof raw.duration === "number" ? raw.duration : null,
    };
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(n) ? n : lo)));

/**
 * The cover art Home Assistant shows for a player. entity_picture is either
 * an HA path (the media_player_proxy, which needs our token) or a remote URL.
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
