import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useState } from "preact/hooks";
import type { AgendaDay } from "../../../../shared/calendar.js";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../../../../shared/weather.js";
import { nudgeTemperature, setBrightness, opensSheet, rangeText, tapAction, displayTiles, type Tile } from "../../display/controls.js";
import { useAgenda, useForecast, useNow } from "../../display/data.js";
import { EventDetails, EventLabel, useEventDetails, type EventTap } from "../../display/EventDetails.js";
import { WeatherAlertDetails, useWeatherAlertDetails, type WeatherAlertTap } from "../../display/WeatherAlertDetails.js";
import { CoverButtons } from "../../display/CoverButtons.js";
import { ControlSheet, useControlSheet } from "../../display/ControlSheet.js";
import { useLongPress } from "../../display/longPress.js";
import { MiniArt, MiniProgress, MiniTransport, miniText, useMini, type MediaContext } from "../../display/MiniPlayer.js";
import { ControlGlyph, WeatherGlyph } from "../../display/icons.js";
import { dashboardTitle } from "../../../../shared/types.js";
import type { ThemeProps } from "../../display/theme.js";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/300.css";
import "./material.css";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";

const NO_CALENDARS: string[] = [];
const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

function WeatherCard(props: { conn: Connection | null; entities: HassEntities; weatherEntity: string; alertsEntity: string; showHourly: boolean; alertTap: WeatherAlertTap }) {
  const entity = props.weatherEntity ? props.entities[props.weatherEntity] : undefined;
  const forecast = useForecast(props.conn, props.weatherEntity);
  const hourly = useForecast(props.conn, props.showHourly ? props.weatherEntity : "", "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 8);
  const alerts = parseWeatherAlerts(props.alertsEntity ? props.entities[props.alertsEntity] : undefined);
  const today = forecast[0];

  if (!props.weatherEntity) {
    return (
      <section class="m3-card">
        <h2 class="m3-title">Weather</h2>
        <p class="m3-muted">Choose a weather entity in /admin.</p>
      </section>
    );
  }
  return (
    <section class="m3-card m3-weather wxfx-host">
      <WeatherFx condition={entity?.state} night={isNightFromSun(props.entities)} look="soft" />
      <div class="m3-weather-now">
        <WeatherGlyph icon={weatherIcon(entity?.state)} class="m3-weather-icon" />
        <div>
          <div class="m3-display">{round(entity?.attributes.temperature) ?? "--"}°</div>
          <div class="m3-weather-cond">{CONDITION_LABEL[entity?.state ?? ""] ?? entity?.state ?? ""}</div>
          {today && (
            <div class="m3-muted">
              H {round(today.temperature) ?? "-"}° · L {round(today.templow) ?? "-"}°
              {today.precipitation_probability ? ` · ${Math.round(today.precipitation_probability)}% rain` : ""}
            </div>
          )}
        </div>
      </div>
      {alerts.length > 0 && (
        <div class="m3-chips">
          {alerts.map((a) => (
            <span key={a.title} {...props.alertTap(a)} class={`m3-chip m3-chip--${a.severity === "extreme" || a.severity === "severe" ? "error" : "warn"} ev-tap`}>
              {a.title}
            </span>
          ))}
        </div>
      )}
      {hours.length > 0 && (
        <div class="m3-hourly">
          {hours.map((h) => (
            <div key={h.datetime} class="m3-hour">
              <span class="m3-muted">{hourLabel(h.datetime, now)}</span>
              <WeatherGlyph icon={weatherIcon(h.condition)} class="m3-hour-icon" />
              <span>{round(h.temperature) ?? "-"}°</span>
              {(h.precipitation_probability ?? 0) >= 20 && <span class="m3-rain">{Math.round(h.precipitation_probability!)}%</span>}
            </div>
          ))}
        </div>
      )}
      <div class="m3-forecast">
        {forecast.slice(1, 6).map((d) => (
          <div key={d.datetime} class="m3-fday">
            <span class="m3-muted">{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
            <WeatherGlyph icon={weatherIcon(d.condition)} class="m3-fday-icon" />
            <span>
              {round(d.temperature) ?? "-"}° <span class="m3-muted">{round(d.templow) ?? "-"}°</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function dayLabel(d: Date, now: Date) {
  const diff = Math.round((d.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
}

function AgendaCard(props: {
  agenda: AgendaDay[] | null;
  hasCalendars: boolean;
  now: Date;
  showLocation: boolean;
  tap: EventTap;
}) {
  const days = (props.agenda ?? []).filter((d, i) => i === 0 || d.events.length > 0);
  return (
    <section class="m3-card m3-agenda">
      <h2 class="m3-title">Calendar</h2>
      {!props.hasCalendars ? (
        <p class="m3-muted">Choose calendars in /admin.</p>
      ) : props.agenda === null ? (
        <p class="m3-muted">Loading…</p>
      ) : (
        <div class="m3-agenda-days">
          {days.map((d) => (
            <div key={d.date.getTime()} class="m3-agenda-day">
              <h3>{dayLabel(d.date, props.now)}</h3>
              {d.events.length === 0 ? (
                <p class="m3-muted">Nothing scheduled</p>
              ) : (
                <ul>
                  {d.events.map((e) => (
                    <li
                      key={`${e.title}-${e.start.getTime()}`}
                      {...props.tap(e)}
                      class={`ev-tap ${e.allDay ? "is-allday" : ""}`}
                    >
                      <span class="m3-agenda-time">
                        {e.allDay ? "All day" : e.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      </span>
                      <EventLabel event={e} showLocation={props.showLocation} class="m3-agenda-title" />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ControlTile(props: { tile: Tile; conn: Connection | null; onOpen: (entityId: string) => void; media?: MediaContext }) {
  const { tile, conn } = props;
  const mini = useMini(tile, props.media);
  const [pressed, setPressed] = useState(false);
  // Lights: a long press opens the light controls sheet.
  const longPress = useLongPress(tile.kind === "light" ? () => props.onOpen(tile.entityId) : undefined);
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
  if (mini) {
    const t = miniText(mini, tile.name);
    return (
      <div class={`m3-tile is-on is-mini ${mini.player.playing ? "" : "is-paused"}`}>
        <button type="button" class="m3-tile-main" onClick={() => props.onOpen(tile.entityId)} aria-label={`${tile.name}: open the player`}>
          <MiniArt mini={mini} />
          <span class="m3-tile-text">
            <span class="m3-tile-name">{t.title}</span>
            <span class="m3-tile-state">{t.sub}</span>
          </span>
        </button>
        <MiniProgress mini={mini} />
        <MiniTransport mini={mini} class="m3-stepper" />
      </div>
    );
  }
  return (
    <div class={`m3-tile ${tile.active ? "is-on" : ""} ${tile.unavailable ? "is-unavailable" : ""} ${pressed ? "is-pressed" : ""}`}>
      <button
        type="button"
        class={`m3-tile-main ${tile.kind === "light" ? "lt-pressable" : ""}`}
        {...longPress.handlers}
        onClick={() => !longPress.consumed() && press()}
        disabled={tile.kind === "readonly" || tile.unavailable}>
        <span class="m3-tile-icon">
          <ControlGlyph domain={tile.domain} />
        </span>
        <span class="m3-tile-text">
          <span class="m3-tile-name">{tile.name}</span>
          {value && <span class="m3-tile-state">{value}</span>}
        </span>
      </button>
      {tile.kind === "light" && tile.active && tile.brightness !== null && conn && (
        <input
          type="range"
          class="m3-slider"
          min={1}
          max={100}
          value={tile.brightness}
          aria-label={`${tile.name} brightness`}
          onChange={(e) => setBrightness(conn, tile, Number((e.target as HTMLInputElement).value))}
        />
      )}
      {tile.kind === "climate" && tile.target !== null && conn && (
        <div class="m3-stepper">
          <button type="button" onClick={() => nudgeTemperature(conn, tile, -1)} aria-label="Lower">−</button>
          <span>{tile.target}°</span>
          <button type="button" onClick={() => nudgeTemperature(conn, tile, 1)} aria-label="Raise">+</button>
        </div>
      )}
      {tile.kind === "cover" && conn && <CoverButtons tile={tile} conn={conn} class="m3-stepper" />}
      {rangeText(tile) && (
        <div class="m3-stepper">
          <button type="button" class="ctl-range" onClick={() => props.onOpen(tile.entityId)}>{rangeText(tile)}</button>
        </div>
      )}
    </div>
  );
}

export function MaterialDashboard(props: ThemeProps) {
  const { config, conn, entities, epoch, status } = props;
  const now = useNow(10_000);
  const { dark } = props;
  const agenda = useAgenda(conn, config.display.kind === "hub" ? NO_CALENDARS : config.display.calendars, config.display.calendarDays, epoch, config.display.calendarFilters);
  const eventDetails = useEventDetails();
  const weatherAlerts = parseWeatherAlerts(config.display.weatherAlertsEntity ? entities[config.display.weatherAlertsEntity] : undefined);
  const alertDetails = useWeatherAlertDetails(weatherAlerts);
  const sheet = useControlSheet();
  const media: MediaContext = { displayId: props.id, entities, maPlayers: props.maPlayers, conn };
  const tiles = displayTiles(config.display, entities, props.maPlayers);
  // The ThinkSmart View shows weather, room controls and alerts only, in one portrait column.
  const hub = config.display.kind === "hub";

  return (
    <div class={`m3 ${dark ? "m3--dark" : "m3--light"} m3--grad-${config.display.gradient ?? "aurora"} ${hub ? "m3--hub" : ""}`}>
      <header class="m3-top">
        <div>
          <div class="m3-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
          <div class="m3-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        </div>
        <div class="m3-top-right">
          <span class="m3-name">{dashboardTitle(config.display, config.display.name)}</span>
          {status.state !== "connected" && (
            <span class="m3-chip m3-chip--warn">{status.state === "connecting" ? "Reconnecting…" : status.message}</span>
          )}
        </div>
      </header>

      {props.alerts.length > 0 && (
        <div class="m3-banners" role="alert">
          {props.alerts.map((a) => (
            <div key={a.ruleId} class={`m3-banner m3-banner--${a.severity}`}>
              <span class="m3-banner-dot" />
              {a.message}
            </div>
          ))}
        </div>
      )}

      <main class="m3-grid">
        <WeatherCard conn={conn} entities={entities} weatherEntity={config.display.weatherEntity} alertsEntity={config.display.weatherAlertsEntity} showHourly={config.display.showHourly} alertTap={alertDetails.tap} />
        {!hub && (
          <AgendaCard
            agenda={agenda}
            hasCalendars={config.display.calendars.length > 0}
            now={now}
            showLocation={config.display.showEventLocation}
            tap={eventDetails.tap}
          />
        )}
        <section class="m3-card m3-controls">
          <h2 class="m3-title">Room</h2>
          {tiles.length === 0 ? (
            <p class="m3-muted">Choose room controls in /admin.</p>
          ) : (
            <div class="m3-tiles">
              {tiles.map((t) => (
                <ControlTile key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} media={media} />
              ))}
            </div>
          )}
        </section>
      </main>

      {eventDetails.open && <EventDetails event={eventDetails.open} entities={entities} onClose={eventDetails.close} />}
      {alertDetails.open && <WeatherAlertDetails alert={alertDetails.open} onClose={alertDetails.close} />}
      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
    </div>
  );
}

