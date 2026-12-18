/** Web Mercator tile math for the radar map. */

export interface TilePoint {
  /** Fractional tile coordinates at zoom z. */
  x: number;
  y: number;
}

export function lonLatToTile(lon: number, lat: number, z: number): TilePoint {
  const n = 2 ** z;
  const latRad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * n,
    y: ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  };
}

export interface TilePlacement {
  x: number;
  y: number;
  /** Pixel offset of the tile's top-left from the view's top-left. */
  left: number;
  top: number;
}

/** Tiles covering a width×height view centred on a point, with their offsets. */
export function tilesForView(lon: number, lat: number, z: number, width: number, height: number, tileSize = 256): TilePlacement[] {
  const c = lonLatToTile(lon, lat, z);
  const n = 2 ** z;
  const cx = c.x * tileSize;
  const cy = c.y * tileSize;
  const x0 = Math.floor((cx - width / 2) / tileSize);
  const x1 = Math.floor((cx + width / 2) / tileSize);
  const y0 = Math.max(0, Math.floor((cy - height / 2) / tileSize));
  const y1 = Math.min(n - 1, Math.floor((cy + height / 2) / tileSize));
  const out: TilePlacement[] = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      out.push({
        x: ((tx % n) + n) % n,
        y: ty,
        left: Math.round(tx * tileSize - (cx - width / 2)),
        top: Math.round(ty * tileSize - (cy - height / 2)),
      });
    }
  }
  return out;
}
