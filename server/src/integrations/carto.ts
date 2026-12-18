/**
 * CARTO basemap tiles for the Frame TV radar. Since September 2026 CARTO
 * serves basemaps only with an API key (carto.com/basemaps/apikey), passed as
 * ?key= on each tile. The server adds the saved key, so it stays off the
 * displays, and keeps recent tiles in memory so a TV reload costs nothing.
 */

export const CARTO_BASE_URL = "https://basemaps.cartocdn.com";
/** The only style the dashboards use. */
export const CARTO_STYLE = "dark_all";

export interface TileRequest {
  z: number;
  x: number;
  y: number;
  retina: boolean;
}

/** Parse z, x and "y.png" / "y@2x.png" from a tile path. Null when out of range. */
export function parseTile(z: string, x: string, file: string): TileRequest | null {
  const m = /^(\d{1,7})(@2x)?\.png$/.exec(file);
  if (!m || !/^\d{1,2}$/.test(z) || !/^\d{1,7}$/.test(x)) return null;
  const zi = Number(z);
  const xi = Number(x);
  const yi = Number(m[1]);
  if (zi > 20) return null;
  const n = 2 ** zi;
  if (xi >= n || yi >= n) return null;
  return { z: zi, x: xi, y: yi, retina: Boolean(m[2]) };
}

export function cartoTileUrl(base: string, t: TileRequest, apiKey: string): string {
  return `${base}/${CARTO_STYLE}/${t.z}/${t.x}/${t.y}${t.retina ? "@2x" : ""}.png?key=${encodeURIComponent(apiKey)}`;
}

interface CachedTile {
  body: Buffer;
  type: string;
  at: number;
}

/** Fetches tiles with the key and remembers the most recent ones. */
export class CartoTiles {
  private cache = new Map<string, CachedTile>();

  constructor(
    private readonly base = CARTO_BASE_URL,
    private readonly maxEntries = 400,
    private readonly ttlMs = 24 * 60 * 60_000,
  ) {}

  /** Forget cached tiles, e.g. when the key changes. */
  clear(): void {
    this.cache.clear();
  }

  async get(t: TileRequest, apiKey: string, now = Date.now()): Promise<CachedTile> {
    const id = `${t.z}/${t.x}/${t.y}${t.retina ? "@2x" : ""}`;
    const hit = this.cache.get(id);
    if (hit && now - hit.at < this.ttlMs) {
      // Move to the end so the oldest-used tile is evicted first.
      this.cache.delete(id);
      this.cache.set(id, hit);
      return hit;
    }
    const res = await fetch(cartoTileUrl(this.base, t, apiKey), { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw Object.assign(new Error(`CARTO returned HTTP ${res.status}`), { status: res.status });
    const tile = {
      body: Buffer.from(await res.arrayBuffer()),
      type: res.headers.get("content-type") ?? "image/png",
      at: now,
    };
    this.cache.delete(id);
    this.cache.set(id, tile);
    while (this.cache.size > this.maxEntries) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.delete(oldest);
    }
    return tile;
  }
}
