import type { Connection } from "home-assistant-js-websocket";
import { useEffect, useState } from "preact/hooks";
import { dashboardTitle } from "../../../../shared/types.js";
import { agendaDayLabel, spanLabel } from "../../../../shared/calendar.js";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../../../../shared/weather.js";
import { EventLabel } from "../../display/EventDetails.js";
import { useDisplayAgenda, useForecast, useNow } from "../../display/data.js";
import { DoorbellVideo } from "../../display/Doorbell.js";
import { WeatherGlyph } from "../../display/icons.js";
import type { ThemeProps } from "../../display/theme.js";
import { RadarMap } from "./RadarMap.js";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "./frame.css";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

/** Home location from HA's core config. */
function useHomeLocation(conn: Connection | null, epoch: number) {
  const [loc, setLoc] = useState<{ lat: number; lon: number } | null>(null);
  useEffect(() => {
    if (!conn) return;
    conn
      .sendMessagePromise<{ latitude?: number; longitude?: number }>({ type: "get_config" })
      .then((c) => {
        if (typeof c.latitude === "number" && typeof c.longitude === "number") setLoc({ lat: c.latitude, lon: c.longitude });
      })
      .catch(() => {});
  }, [conn, epoch]);
  return loc;
}

export function FrameDashboard(props: ThemeProps) {
  const { config, conn, entities, epoch, status } = props;
  const now = useNow(10_000);
  const { weatherEntity, weatherAlertsEntity, calendars } = config.display;
  const weather = weatherEntity ? entities[weatherEntity] : undefined;
  const forecast = useForecast(conn, weatherEntity);
  const hourly = useForecast(conn, config.display.showHourly ? weatherEntity : "", "hourly");
  const hours = upcomingHours(hourly, now, 6);
  const agenda = useDisplayAgenda(conn, config, epoch);
  const home = useHomeLocation(conn, epoch);
  const nws = parseWeatherAlerts(weatherAlertsEntity ? entities[weatherAlertsEntity] : undefined);
  const today = agenda?.days[0]?.events ?? [];
  // The TV has room for about four rows, so long events take at most two.
  const spans = (agenda?.spans ?? []).slice(0, 2);
  // Events after today, each tagged with its day ("Tomorrow", "Fri", "Dec 28").
  const later = (agenda?.days ?? []).slice(1).flatMap((d) => d.events.map((e) => ({ e, day: agendaDayLabel(d.date, now, "short") })));
  const { doorbell } = config.display;
  // The Frame TV shows no title unless one is set in admin.
  const title = dashboardTitle(config.display, "");
  const showCamera = doorbell.persistent && Boolean(doorbell.stream) && config.hasGo2rtc;
  const personHere = Boolean(doorbell.personEntity) && entities[doorbell.personEntity]?.state === "on";
  const upcoming = today.filter((e) => e.allDay || e.start.getTime() > now.getTime() - 30 * 60_000);

  return (
    <div class={`fr ${props.dark ? "" : "fr--light"}`}>
      {config.immichKioskUrl ? (
        <iframe class="fr-photos" src={config.immichKioskUrl} title="Photos" allow="autoplay; fullscreen" />
      ) : (
        <div class="fr-photos fr-photos--empty">Add your Immich Kiosk URL in /admin → Connections.</div>
      )}

      {(props.alerts.length > 0 || nws.length > 0) && (
        <div class="fr-alerts" role="alert">
          {props.alerts.map((a) => (
            <div key={a.ruleId} class={`fr-alert fr-alert--${a.severity}`}>{a.message}</div>
          ))}
          {nws.map((a) => (
            <div key={a.title} class={`fr-alert fr-alert--${a.severity === "extreme" || a.severity === "severe" ? "critical" : "warning"}`}>
              {a.title}
            </div>
          ))}
        </div>
      )}

      <div class="fr-scrim" />

      {showCamera && (
        <section class={`fr-camera ${personHere ? "is-alert" : ""}`}>
          <DoorbellVideo displayId={props.id} format={doorbell.format} />
          <div class="fr-camera-label">{personHere ? "Someone's at the door" : "Front door"}</div>
        </section>
      )}

      <section class="fr-left">
        {title && <div class="fr-title">{title}</div>}
        <div class="fr-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="fr-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        {calendars.length > 0 && (spans.length > 0 || upcoming.length > 0 || later.length > 0) && (
          <ul class="fr-events">
            {spans.map((e) => (
              <li key={`s-${e.title}-${e.start.getTime()}`} class="ev-spans">
                <span class="fr-when ev-span-when">{spanLabel(e)}</span>
                <EventLabel event={e} showLocation={config.display.showEventLocation} />
              </li>
            ))}
            {upcoming.slice(0, 4 - spans.length).map((e) => (
              <li key={`t-${e.title}-${e.start.getTime()}`}>
                <span class="fr-when">{e.allDay ? "Today" : e.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                <EventLabel event={e} showLocation={config.display.showEventLocation} />
              </li>
            ))}
            {later.slice(0, Math.max(1, 4 - spans.length - upcoming.length)).map(({ e, day }) => (
              <li key={`m-${e.title}-${e.start.getTime()}`} class="is-tomorrow">
                <span class="fr-when">{day}</span>
                <EventLabel event={e} showLocation={config.display.showEventLocation} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="fr-right">
        {home && <RadarMap lat={home.lat} lon={home.lon} hasCartoKey={config.hasCartoKey} />}
        {weather && (
          <div class="fr-weather">
            <div class="fr-now wxfx-host">
              <WeatherFx condition={weather.state} night={isNightFromSun(entities)} look="photo" />
              <WeatherGlyph icon={weatherIcon(weather.state)} class="fr-now-icon" />
              <div>
                <div class="fr-temp">{round(weather.attributes.temperature) ?? "--"}°</div>
                <div class="fr-cond">
                  {CONDITION_LABEL[weather.state] ?? weather.state}
                  {forecast[0] && ` · H ${round(forecast[0].temperature) ?? "-"}° L ${round(forecast[0].templow) ?? "-"}°`}
                </div>
              </div>
            </div>
            {hours.length > 0 && (
              <div class="fr-hours">
                {hours.map((h) => (
                  <div key={h.datetime}>
                    <span class="fr-dim">{hourLabel(h.datetime, now)}</span>
                    <WeatherGlyph icon={weatherIcon(h.condition)} class="fr-hour-icon" />
                    <span>{round(h.temperature) ?? "-"}°</span>
                  </div>
                ))}
              </div>
            )}
            <div class="fr-days">
              {forecast.slice(1, 4).map((d) => (
                <div key={d.datetime}>
                  <span>{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
                  <WeatherGlyph icon={weatherIcon(d.condition)} class="fr-day-icon" />
                  <span>
                    {round(d.temperature) ?? "-"}° <span class="fr-dim">{round(d.templow) ?? "-"}°</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {status.state !== "connected" && <div class="fr-conn">{status.state === "connecting" ? "Reconnecting…" : status.message}</div>}
    </div>
  );
}
