import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useState } from "preact/hooks";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../../../../shared/weather.js";
import { dashboardTitle } from "../../../../shared/types.js";
import { nudgeTemperature, opensSheet, rangeText, setBrightness, tapAction, displayTiles, type Tile } from "../../display/controls.js";
import { ControlSheet, useControlSheet } from "../../display/ControlSheet.js";
import { useForecast, useNow } from "../../display/data.js";
import { ControlGlyph, WeatherGlyph } from "../../display/icons.js";
import type { ThemeProps } from "../../display/theme.js";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "./hub.css";

/**
 * The hub theme, for small portrait smart displays such as the Lenovo
 * ThinkSmart View (8", 800×1280). It shows weather, room controls and alerts,
 * and nothing else. The doorbell camera pops up over it when a person is
 * detected, like on every other display.
 */

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

function WeatherPanel(props: { conn: Connection | null; entities: HassEntities; weatherEntity: string }) {
  const entity = props.weatherEntity ? props.entities[props.weatherEntity] : undefined;
  const forecast = useForecast(props.conn, props.weatherEntity);
  const hourly = useForecast(props.conn, props.weatherEntity, "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 6);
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
      <div class="hub-wx-row">
        {forecast.slice(1, 6).map((d) => (
          <div key={d.datetime} class="hub-wx-cell">
            <span class="hub-muted">{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
            <WeatherGlyph icon={weatherIcon(d.condition)} class="hub-wx-small" />
            <span>
              {round(d.temperature) ?? "-"}° <span class="hub-muted">{round(d.templow) ?? "-"}°</span>
            </span>
          </div>
        ))}
      </div>
    </section>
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
  const tiles = displayTiles(d, entities, props.maPlayers);
  const nws = parseWeatherAlerts(d.weatherAlertsEntity ? entities[d.weatherAlertsEntity] : undefined);
  const banners = props.alerts.length + nws.length;

  return (
    <div class={`hub ${dark ? "hub--dark" : "hub--light"}`}>
      <header class="hub-top">
        <div class="hub-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="hub-top-side">
          <div class="hub-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
          <div class="hub-name">{dashboardTitle(d, d.name)}</div>
        </div>
        {status.state !== "connected" && (
          <span class="hub-chip hub-chip--warn">{status.state === "connecting" ? "Reconnecting…" : status.message}</span>
        )}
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

      <WeatherPanel conn={conn} entities={entities} weatherEntity={d.weatherEntity} />

      <section class="hub-card hub-controls">
        {tiles.length === 0 ? (
          <p class="hub-muted">Choose room controls in /admin.</p>
        ) : (
          <div class="hub-tiles">
            {tiles.map((t) => (
              <ControlTile key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} />
            ))}
          </div>
        )}
      </section>

      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
    </div>
  );
}
