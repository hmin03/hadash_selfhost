import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useState } from "preact/hooks";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../../../../shared/weather.js";
import { dashboardTitle, type CameraConfig } from "../../../../shared/types.js";
import { nudgeTemperature, opensSheet, rangeText, setBrightness, tapAction, displayTiles, type Tile } from "../../display/controls.js";
import { ControlSheet, useControlSheet } from "../../display/ControlSheet.js";
import { useForecast, useNow } from "../../display/data.js";
import { CameraVideo } from "../../display/Doorbell.js";
import { ControlGlyph, WeatherGlyph } from "../../display/icons.js";
import type { ThemeProps } from "../../display/theme.js";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "./hub.css";

/**
 * The hub theme, for small landscape smart displays such as the Lenovo
 * ThinkSmart View (8", 1280×800). It shows weather, room controls, cameras
 * and alerts, and nothing else. Camera tiles are snapshots refreshed every
 * few seconds, so a low-powered device never decodes more than one live
 * stream: tapping a tile opens that camera live, full screen.
 */

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

/** How often a camera tile's snapshot refreshes. */
const SNAPSHOT_MS = 10_000;
/** A full-screen live view closes itself after this long, so a forgotten stream doesn't run all day. */
const LIVE_TIMEOUT_MS = 3 * 60_000;

/** The admin-set label, or the stream name made readable ("back_yard" → "Back yard"). */
const cameraName = (c: CameraConfig) => c.name || c.stream.replace(/[_-]+/g, " ").replace(/^\w/, (ch) => ch.toUpperCase());

function WeatherPanel(props: { conn: Connection | null; entities: HassEntities; weatherEntity: string }) {
  const entity = props.weatherEntity ? props.entities[props.weatherEntity] : undefined;
  const forecast = useForecast(props.conn, props.weatherEntity);
  const hourly = useForecast(props.conn, props.weatherEntity, "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 5);
  const today = forecast[0];

  if (!props.weatherEntity) {
    return (
      <section class="hub-card hub-weather">
        <p class="hub-muted">Choose a weather entity in /admin.</p>
      </section>
    );
  }
  return (
    <section class="hub-card hub-weather wxfx-host">
      <WeatherFx condition={entity?.state} night={isNightFromSun(props.entities)} look="soft" />
      <div class="hub-wx-now">
        <WeatherGlyph icon={weatherIcon(entity?.state)} class="hub-wx-icon" />
        <div>
          <div class="hub-wx-temp">{round(entity?.attributes.temperature) ?? "--"}°</div>
          <div class="hub-wx-cond">{CONDITION_LABEL[entity?.state ?? ""] ?? entity?.state ?? ""}</div>
        </div>
      </div>
      {today && (
        <div class="hub-muted hub-wx-hilo">
          H {round(today.temperature) ?? "-"}° · L {round(today.templow) ?? "-"}°
          {today.precipitation_probability ? ` · ${Math.round(today.precipitation_probability)}% rain` : ""}
        </div>
      )}
      {hours.length > 0 && (
        <div class="hub-wx-row">
          {hours.map((h) => (
            <div key={h.datetime} class="hub-wx-cell">
              <span class="hub-muted">{hourLabel(h.datetime, now)}</span>
              <WeatherGlyph icon={weatherIcon(h.condition)} class="hub-wx-small" />
              <span>{round(h.temperature) ?? "-"}°</span>
            </div>
          ))}
        </div>
      )}
      <ul class="hub-wx-days">
        {forecast.slice(1, 6).map((d) => (
          <li key={d.datetime}>
            <span class="hub-wx-day">{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
            <WeatherGlyph icon={weatherIcon(d.condition)} class="hub-wx-small" />
            <span class="hub-wx-rain">{(d.precipitation_probability ?? 0) >= 20 ? `${Math.round(d.precipitation_probability!)}%` : ""}</span>
            <span class="hub-wx-range">
              {round(d.temperature) ?? "-"}° <span class="hub-muted">{round(d.templow) ?? "-"}°</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A camera's latest snapshot, refreshed every SNAPSHOT_MS. */
function CameraTile(props: { displayId: string; index: number; camera: CameraConfig; alert: boolean; onOpen: () => void }) {
  const [tick, setTick] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), SNAPSHOT_MS);
    return () => clearInterval(t);
  }, []);
  const name = cameraName(props.camera);
  const src = `/api/displays/${encodeURIComponent(props.displayId)}/cameras/${props.index}/snapshot.jpg?t=${tick}`;
  return (
    <button type="button" class={`hub-cam ${props.alert ? "is-alert" : ""}`} onClick={props.onOpen} aria-label={`${name}: open live view`}>
      <img src={src} alt="" onLoad={() => setFailed(false)} onError={() => setFailed(true)} />
      {failed && <span class="hub-cam-offline">No picture</span>}
      <span class="hub-cam-label">
        {props.alert && <span class="hub-dot" />}
        {name}
      </span>
    </button>
  );
}

/** One camera live, full screen, with buttons to step through the others. */
function CameraLive(props: { displayId: string; cameras: CameraConfig[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const { cameras, index, onClose } = props;
  const camera = cameras[index];
  useEffect(() => {
    const t = setTimeout(onClose, LIVE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [index, onClose]);
  if (!camera) return null;
  const step = (d: number) => props.onIndex((index + d + cameras.length) % cameras.length);
  return (
    <div class="hub-live" role="dialog" aria-label={`${cameraName(camera)} live view`}>
      <CameraVideo key={index} displayId={props.displayId} camera={index} format={camera.format} label={cameraName(camera)} class="hub-live-media" />
      <header class="hub-live-bar">
        <span class="hub-dot hub-dot--live" />
        <strong>{cameraName(camera)}</strong>
        {cameras.length > 1 && (
          <span class="hub-live-steps">
            <button type="button" onClick={() => step(-1)} aria-label="Previous camera">‹</button>
            <span>{index + 1} / {cameras.length}</span>
            <button type="button" onClick={() => step(1)} aria-label="Next camera">›</button>
          </span>
        )}
        <button type="button" class="hub-live-close" onClick={onClose}>Close</button>
      </header>
    </div>
  );
}

function ControlTile(props: { tile: Tile; conn: Connection | null; onOpen: (entityId: string) => void }) {
  const { tile, conn } = props;
  const [pressed, setPressed] = useState(false);
  const press = () => {
    if (opensSheet(tile)) return props.onOpen(tile.entityId);
    if (!conn) return;
    const p = tapAction(conn, tile);
    if (!p) return;
    setPressed(true);
    p.catch(() => {}).finally(() => setTimeout(() => setPressed(false), 250));
  };
  const value =
    tile.kind === "climate" && tile.current !== null
      ? `${Math.round(tile.current)}° now`
      : tile.brightness !== null
        ? `${tile.brightness}%`
        : tile.stateText;
  return (
    <div class={`hub-tile ${tile.active ? "is-on" : ""} ${tile.unavailable ? "is-unavailable" : ""} ${pressed ? "is-pressed" : ""}`}>
      <button type="button" class="hub-tile-main" onClick={press} disabled={tile.kind === "readonly" || tile.unavailable}>
        <span class="hub-tile-icon">
          <ControlGlyph domain={tile.domain} />
        </span>
        <span class="hub-tile-text">
          <span class="hub-tile-name">{tile.name}</span>
          {value && <span class="hub-tile-state">{value}</span>}
        </span>
      </button>
      {tile.kind === "light" && tile.active && tile.brightness !== null && conn && (
        <input
          type="range"
          class="hub-slider"
          min={1}
          max={100}
          value={tile.brightness}
          aria-label={`${tile.name} brightness`}
          onChange={(e) => setBrightness(conn, tile, Number((e.target as HTMLInputElement).value))}
        />
      )}
      {tile.kind === "climate" && tile.target !== null && conn && (
        <div class="hub-stepper">
          <button type="button" onClick={() => nudgeTemperature(conn, tile, -1)} aria-label="Lower">−</button>
          <span>{tile.target}°</span>
          <button type="button" onClick={() => nudgeTemperature(conn, tile, 1)} aria-label="Raise">+</button>
        </div>
      )}
      {rangeText(tile) && (
        <div class="hub-stepper">
          <button type="button" class="ctl-range" onClick={() => props.onOpen(tile.entityId)}>{rangeText(tile)}</button>
        </div>
      )}
    </div>
  );
}

export function HubDashboard(props: ThemeProps) {
  const { config, conn, entities, status, dark } = props;
  const d = config.display;
  const now = useNow(10_000);
  const sheet = useControlSheet();
  const [live, setLive] = useState<number | null>(null);
  const closeLive = useCallback(() => setLive(null), []);
  const tiles = displayTiles(d, entities, props.maPlayers);
  const cameras = config.hasGo2rtc ? d.cameras : [];
  const nws = parseWeatherAlerts(d.weatherAlertsEntity ? entities[d.weatherAlertsEntity] : undefined);
  const personHere = Boolean(d.doorbell.personEntity) && entities[d.doorbell.personEntity]?.state === "on";
  const banners = props.alerts.length + nws.length;
  const layout = cameras.length === 0 ? "no-cams" : tiles.length === 0 ? "no-tiles" : "both";

  return (
    <div class={`hub ${dark ? "hub--dark" : "hub--light"}`}>
      <header class="hub-top">
        <div class="hub-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="hub-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        <div class="hub-top-right">
          {status.state !== "connected" && (
            <span class="hub-chip hub-chip--warn">{status.state === "connecting" ? "Reconnecting…" : status.message}</span>
          )}
          <span class="hub-name">{dashboardTitle(d, d.name)}</span>
        </div>
      </header>

      {banners > 0 && (
        <div class="hub-banners" role="alert">
          {props.alerts.map((a) => (
            <div key={a.ruleId} class={`hub-banner hub-banner--${a.severity}`}>
              <span class="hub-dot" />
              {a.message}
            </div>
          ))}
          {nws.map((a) => (
            <div key={a.title} class={`hub-banner hub-banner--${a.severity === "extreme" || a.severity === "severe" ? "critical" : "warning"}`}>
              <span class="hub-dot" />
              {a.title}
            </div>
          ))}
        </div>
      )}

      <main class={`hub-grid hub-grid--${layout}`}>
        <WeatherPanel conn={conn} entities={entities} weatherEntity={d.weatherEntity} />

        {cameras.length > 0 && (
          <section class={`hub-card hub-cams hub-cams--${cameras.length > 4 ? "many" : cameras.length}`}>
            {cameras.map((c, i) => (
              <CameraTile
                key={c.stream}
                displayId={props.id}
                index={i}
                camera={c}
                alert={personHere && c.stream === d.doorbell.stream}
                onOpen={() => setLive(i)}
              />
            ))}
          </section>
        )}

        {(tiles.length > 0 || cameras.length === 0) && (
          <section class="hub-card hub-controls">
            {tiles.length === 0 ? (
              <p class="hub-muted">Choose room controls and cameras in /admin.</p>
            ) : (
              <div class="hub-tiles">
                {tiles.map((t) => (
                  <ControlTile key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {live !== null && <CameraLive displayId={props.id} cameras={cameras} index={live} onIndex={setLive} onClose={closeLive} />}
      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
    </div>
  );
}
