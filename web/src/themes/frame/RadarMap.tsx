import { useEffect, useRef, useState } from "preact/hooks";
import { tilesForView } from "../../../../shared/tiles.js";

/**
 * Animated rain radar centred on home, drawn from plain map tiles so it
 * needs no map library. Radar: RainViewer's free Weather Maps API (personal
 * use, past 2 hours, zoom ≤ 7, Universal Blue palette). Base map: CARTO, through
 * the server's /api/tiles/carto proxy, which adds the admin's API key.
 */

const VIEW_W = 480;
const VIEW_H = 360;
const ZOOM = 7;
const RADAR_COLOR = 2; // Universal Blue, the only scheme left on the free API.
const FRAMES = 6;

interface RadarFrame {
  time: number;
  path: string;
}

interface Maps {
  host: string;
  radar: { past: RadarFrame[] };
}

function useRadarFrames() {
  const [data, setData] = useState<{ host: string; frames: RadarFrame[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch("https://api.rainviewer.com/public/weather-maps.json");
        if (!r.ok) return;
        const maps = (await r.json()) as Maps;
        if (!cancelled) setData({ host: maps.host, frames: maps.radar.past.slice(-FRAMES) });
      } catch {
        /* keep the last frames */
      }
    };
    load();
    const t = setInterval(load, 10 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);
  return data;
}

export function RadarMap(props: { lat: number; lon: number; hasCartoKey: boolean }) {
  const data = useRadarFrames();
  const [frame, setFrame] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / VIEW_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const count = data?.frames.length ?? 0;
  useEffect(() => {
    if (count === 0) return;
    setFrame(count - 1);
    let i = 0;
    let t: ReturnType<typeof setTimeout>;
    const step = () => {
      i = (i + 1) % count;
      setFrame(i);
      // Hold on the newest frame a little longer.
      t = setTimeout(step, i === count - 1 ? 2500 : 600);
    };
    t = setTimeout(step, 2500);
    return () => clearTimeout(t);
  }, [count]);

  const tiles = tilesForView(props.lon, props.lat, ZOOM, VIEW_W, VIEW_H);
  // On 4K screens the map is drawn larger, so fetch double-resolution tiles.
  const hiRes = scale * (window.devicePixelRatio || 1) > 1.3;
  const current = data?.frames[frame];

  return (
    <div class="fr-radar" ref={wrap} style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
      <div class="fr-radar-inner" style={{ width: VIEW_W, height: VIEW_H, transform: `scale(${scale})` }}>
        {tiles.map((t) => (
          <img
            key={`b${t.x}-${t.y}`}
            class="fr-tile"
            style={{ left: t.left, top: t.top }}
            src={
              // With a saved key the server fetches the tile; without one CARTO
              // shows its "API KEY REQUIRED" tile, which tells the admin what to do.
              props.hasCartoKey
                ? `/api/tiles/carto/${ZOOM}/${t.x}/${t.y}${hiRes ? "@2x" : ""}.png`
                : `https://basemaps.cartocdn.com/dark_all/${ZOOM}/${t.x}/${t.y}${hiRes ? "@2x" : ""}.png`
            }
            alt=""
          />
        ))}
        {data?.frames.map((f, i) => (
          <div key={f.time} class="fr-radar-layer" style={{ opacity: i === frame ? 0.85 : 0 }}>
            {tiles.map((t) => (
              <img
                key={`r${t.x}-${t.y}`}
                class="fr-tile"
                style={{ left: t.left, top: t.top }}
                src={`${data.host}${f.path}/${hiRes ? 512 : 256}/${ZOOM}/${t.x}/${t.y}/${RADAR_COLOR}/1_1.png`}
                alt=""
              />
            ))}
          </div>
        ))}
        <div class="fr-home" style={{ left: VIEW_W / 2, top: VIEW_H / 2 }} />
      </div>
      <div class="fr-radar-meta">
        <span>Radar{current ? ` · ${new Date(current.time * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</span>
        <span class="fr-attrib">RainViewer · © OpenStreetMap · © CARTO</span>
      </div>
    </div>
  );
}
