/**
 * Music Assistant data as the display uses it. The server reads Music
 * Assistant through Home Assistant's music_assistant actions and trims the
 * results to this shape; image URLs are rewritten to go through the server.
 */

export type MediaKind = "track" | "album" | "artist" | "playlist" | "radio" | "audiobook" | "podcast";

export const MEDIA_KINDS: readonly MediaKind[] = ["track", "album", "artist", "playlist", "radio", "audiobook", "podcast"];

/** What the browse tabs can list from the library. */
export const LIBRARY_KINDS: readonly MediaKind[] = ["playlist", "album", "artist", "radio", "track"];

export interface MediaItem {
  uri: string;
  kind: MediaKind;
  name: string;
  /** Artists, joined, for tracks and albums. */
  subtitle: string;
  /** A display-server URL, or null when Music Assistant has no image. */
  image: string | null;
  favorite: boolean;
}

export interface SearchResults {
  tracks: MediaItem[];
  albums: MediaItem[];
  artists: MediaItem[];
  playlists: MediaItem[];
  radio: MediaItem[];
}

export interface QueueEntry {
  queueItemId: string;
  name: string;
  subtitle: string;
  image: string | null;
  duration: number | null;
}

export interface QueueInfo {
  shuffle: boolean;
  repeat: "off" | "one" | "all";
  /** Index of the playing item in the full queue. */
  currentIndex: number | null;
  /** Queue items from the current one on (the server asks for a window). */
  items: QueueEntry[];
  total: number;
}

export const isMediaKind = (v: unknown): v is MediaKind => typeof v === "string" && (MEDIA_KINDS as readonly string[]).includes(v);

/** "3:07", or "1:02:03" past an hour. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return "";
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * Room controls can be Music Assistant players, picked from Music Assistant
 * rather than Home Assistant. They're stored as "ma:<player id>".
 */
export const MA_PREFIX = "ma:";
export const isMaPlayerId = (id: string) => id.startsWith(MA_PREFIX) && id.length > MA_PREFIX.length;
export const maPlayerId = (id: string) => id.slice(MA_PREFIX.length);
export const MA_ROOM_ID_RE = /^ma:[\x21-\x7e]{1,200}$/;

/** A Music Assistant player as the display sees it, pushed live by the server. */
export interface MaPlayerState {
  /** "ma:<player id>". */
  id: string;
  name: string;
  available: boolean;
  powered: boolean | null;
  state: "playing" | "paused" | "idle";
  title: string;
  artist: string;
  album: string;
  /** A display-server URL for the playing item's art. */
  image: string | null;
  /** Seconds. */
  duration: number | null;
  /** Seconds at positionAt. */
  position: number | null;
  /** Epoch ms. */
  positionAt: number | null;
  /** 0–100. */
  volume: number | null;
  muted: boolean;
  shuffle: boolean | null;
  repeat: "off" | "one" | "all" | null;
  can: {
    pause: boolean;
    seek: boolean;
    volume: boolean;
    mute: boolean;
    nextPrevious: boolean;
    power: boolean;
  };
}

/** A Music Assistant player for the admin's room control picker. */
export interface MaPlayerChoice {
  id: string;
  name: string;
  available: boolean;
}
