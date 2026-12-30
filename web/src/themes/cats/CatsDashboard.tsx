import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { agendaDayLabel, agendaDaysToShow, type Agenda } from "../../../../shared/calendar.js";
import { dashboardTitle, type PublicDisplayConfig } from "../../../../shared/types.js";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon, type ForecastDay } from "../../../../shared/weather.js";
import { nudgeTemperature, setBrightness, opensSheet, rangeText, tapAction, displayTiles, tileValue, type Tile } from "../../display/controls.js";
import { CatsNewTasks } from "./NewTasks.js";
import { DueChip } from "../../display/DueChip.js";
import { EventDetails, EventLabel, EventSpans, useEventDetails, type EventTap } from "../../display/EventDetails.js";
import { CoverButtons } from "../../display/CoverButtons.js";
import { ControlSheet, useControlSheet } from "../../display/ControlSheet.js";
import { useLongPress } from "../../display/longPress.js";
import { TaskDetails, useTaskDetails } from "../../display/TaskDetails.js";
import { WeatherAlertDetails, useWeatherAlertDetails, type WeatherAlertTap } from "../../display/WeatherAlertDetails.js";
import { MiniArt, MiniProgress, MiniTransport, miniText, useMini, type MediaContext } from "../../display/MiniPlayer.js";
import { useDisplayAgenda, useForecast, useDisplayTasks, useNow, type DisplayTasks, type Task } from "../../display/data.js";
import { useNewTasks } from "../../display/NewTasks.js";
import type { ThemeProps } from "../../display/theme.js";
import { ControlIcon, Fish, Heart, Mascot, Paw, PeekCat, WeatherIconArt } from "./art.js";
import { Bursts, CatWorld, Purrfect, type Burst } from "./effects.js";
import "@fontsource/fredoka/400.css";
import "@fontsource/fredoka/600.css";
import "./cats.css";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";

/** Reveal text one character at a time whenever it changes. */
function useTypewriter(text: string, cps = 40) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    setShown("");
    let i = 0;
    const t = setInterval(() => {
      i++;
      setShown(text.slice(0, i));
      if (i >= text.length) clearInterval(t);
    }, 1000 / cps);
    return () => clearInterval(t);
  }, [text, cps]);
  return shown;
}

function Card(props: { title?: string; tone: string; class?: string; children: preact.ComponentChildren }) {
  return (
    <section class={`cats-card cats-card--${props.tone} ${props.class ?? ""}`}>
      {props.title && (
        <h2 class="cats-tag">
          <span>{props.title}</span>
        </h2>
      )}
      {props.children}
    </section>
  );
}

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

function weatherLines(entity: HassEntities[string] | undefined, today: ForecastDay | undefined): string {
  if (!entity || entity.state === "unavailable") return "Mrrp? I can't see the sky right now.";
  const temp = round(entity.attributes.temperature);
  const unit = (entity.attributes.temperature_unit as string | undefined) ?? "°";
  const label = (CONDITION_LABEL[entity.state] ?? entity.state).toLowerCase();
  const lines = [`Meow! It's ${temp ?? "?"}${unit.startsWith("°") ? "°" : unit} and ${label}.`];
  if (today && (today.temperature !== undefined || today.templow !== undefined)) {
    lines.push(`High ${round(today.temperature) ?? "?"}°, low ${round(today.templow) ?? "?"}°.`);
  }
  if (today?.precipitation_probability && today.precipitation_probability >= 40) {
    lines.push(`${Math.round(today.precipitation_probability)}% chance of rain. Stay dry, kitten!`);
  }
  return lines.join("\n");
}

function WeatherCard(props: { config: PublicDisplayConfig; conn: Connection | null; entities: HassEntities; alertTap: WeatherAlertTap }) {
  const { weatherEntity, weatherAlertsEntity } = props.config.display;
  const entity = weatherEntity ? props.entities[weatherEntity] : undefined;
  const forecast = useForecast(props.conn, weatherEntity);
  const hourly = useForecast(props.conn, props.config.display.showHourly ? weatherEntity : "", "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 6);
  const text = useTypewriter(weatherLines(entity, forecast[0]));
  const alerts = parseWeatherAlerts(weatherAlertsEntity ? props.entities[weatherAlertsEntity] : undefined);
  const icon = weatherIcon(entity?.state);

  if (!weatherEntity) {
    return (
      <Card title="Weather" tone="sky" class="cats-weather">
        <p class="cats-dim">Pick a weather entity in /admin.</p>
      </Card>
    );
  }
  return (
    <Card title="Weather" tone="sky" class="cats-weather wxfx-host">
      <WeatherFx condition={entity?.state} night={isNightFromSun(props.entities)} look="cartoon" />
      <div class="cats-weather-now">
        <Mascot weather={entity ? icon : undefined} size="5.8rem" />
        <div class="cats-weather-stat">
          <WeatherIconArt icon={icon} size="3rem" class="cats-bob" />
          <div class="cats-temp">{round(entity?.attributes.temperature) ?? "--"}°</div>
        </div>
      </div>
      <p class="cats-bubble">{text}</p>
      {alerts.length > 0 && (
        <div class="cats-weather-alerts">
          {alerts.slice(0, 2).map((a) => (
            <p key={a.title} {...props.alertTap(a)} class={`cats-warn cats-warn--${a.severity} ev-tap`}>
              <span class="cats-warn-mark">!</span> {a.title}
            </p>
          ))}
        </div>
      )}
      {hours.length > 0 && (
        <div class="cats-hourly">
          {hours.map((h) => (
            <div key={h.datetime} class="cats-hour">
              <span class="cats-dim">{hourLabel(h.datetime, now)}</span>
              <WeatherIconArt icon={weatherIcon(h.condition)} size="1.6rem" />
              <span>{round(h.temperature) ?? "-"}°</span>
              {(h.precipitation_probability ?? 0) >= 20 && <span class="cats-rain">{Math.round(h.precipitation_probability!)}%</span>}
            </div>
          ))}
        </div>
      )}
      <div class="cats-forecast">
        {forecast.slice(1, 5).map((d) => (
          <div key={d.datetime} class="cats-fday">
            <span>{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
            <WeatherIconArt icon={weatherIcon(d.condition)} size="2rem" />
            <span>
              {round(d.temperature) ?? "-"}°<span class="cats-dim"> {round(d.templow) ?? "-"}°</span>
            </span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function TaskCard(props: { list: DisplayTasks; onComplete: (el: HTMLElement, all: boolean) => void }) {
  const { enabled, tasks, error, toggle } = props.list;
  const details = useTaskDetails();
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  const sorted = useMemo(() => [...(tasks ?? [])].sort((a, b) => Number(a.done) - Number(b.done)), [tasks]);
  const done = sorted.filter((t) => t.done).length;
  const next = sorted.find((t) => !t.done)?.id;

  const openTask = details.openId === null ? undefined : sorted.find((t) => t.id === details.openId);

  const onToggle = (t: Task, el: HTMLElement) => {
    toggle(t);
    if (!t.done) {
      props.onComplete(el, done + 1 === sorted.length);
      setToast(done + 1 === sorted.length ? "All done! You're purr-fect!" : "Paw-some! +1 fish treat");
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(""), 3500);
    }
  };

  return (
    <>
      <Card title="Tasks" tone="pink" class="cats-tasks">
        <PeekCat class="cats-peek" />
        {!enabled ? (
          <p class="cats-dim">No task list yet. Choose a Vikunja project in /admin.</p>
        ) : tasks === null ? (
          <p class="cats-dim">{error ? error : "Fetching tasks..."}</p>
        ) : sorted.length === 0 ? (
          <div class="cats-empty">
            <Mascot mood="sleepy" size="6rem" />
            <p>No tasks today. Time for a cat nap!</p>
          </div>
        ) : (
          <>
            <div class="cats-treats">
              <Fish size="2rem" />
              <div class="cats-bar">
                <div class="cats-bar-fill" style={{ width: `${(done / sorted.length) * 100}%` }}>
                  <Paw size="1.3rem" color="#fff" class="cats-bar-paw" />
                </div>
              </div>
              <span>
                {done}/{sorted.length}
              </span>
            </div>
            <ul class="cats-task-list">
              {sorted.map((t) => (
                <li key={t.id}>
                  <button type="button" class={`cats-task ${t.done ? "is-done" : ""} ${t.id === next ? "is-next" : ""}`} onClick={() => details.show(t)} aria-haspopup="dialog">
                    <span class="cats-check">{t.done ? <Paw size="1.3rem" color="#fff" /> : t.id === next ? <Paw size="1.1rem" color="#ff9db5" class="cats-wiggle" /> : null}</span>
                    <span class="cats-task-title">{t.title}</span>
                    {!t.done && <DueChip due={t.due} class="cats-due" />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {toast && (
          <p class="cats-toast">
            <Heart size="1.3rem" /> {toast}
          </p>
        )}
      </Card>
      {openTask && <TaskDetails task={openTask} onToggle={onToggle} onClose={details.close} completeLabel="Done! +1 fish treat" />}
    </>
  );
}

function ScheduleCard(props: {
  agenda: Agenda | null;
  hasCalendars: boolean;
  now: Date;
  showLocation: boolean;
  tap: EventTap;
}) {
  const days = props.agenda ? agendaDaysToShow(props.agenda) : [];
  return (
    <Card title="Schedule" tone="lilac" class="cats-schedule">
      {!props.hasCalendars ? (
        <p class="cats-dim">Choose calendars in /admin.</p>
      ) : props.agenda === null ? (
        <p class="cats-dim">Checking the calendar...</p>
      ) : (
        <div class="cats-days">
          <EventSpans spans={props.agenda.spans} showLocation={props.showLocation} tap={props.tap} class="cats-day" whenClass="cats-when" />
          {days.map((d) => (
          <div key={d.date.getTime()} class="cats-day">
            <h3>
              <Paw size="0.9em" color="#b39bff" /> {agendaDayLabel(d.date, props.now)}
            </h3>
            {d.events.length === 0 ? (
              <p class="cats-dim">Nothing planned. Purr.</p>
            ) : (
              <ul>
                {d.events.slice(0, 5).map((e) => (
                  <li key={`${e.title}-${e.start.getTime()}`} {...props.tap(e)} class="ev-tap">
                    <span class="cats-when">
                      {e.allDay ? "All day" : e.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                    </span>
                    <EventLabel event={e} showLocation={props.showLocation} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function ControlButton(props: { tile: Tile; conn: Connection | null; onOpen: (entityId: string) => void; media?: MediaContext }) {
  const { tile, conn } = props;
  const mini = useMini(tile, props.media);
  const [busy, setBusy] = useState(false);
  // Lights: a long press opens the light controls sheet.
  const longPress = useLongPress(tile.kind === "light" ? () => props.onOpen(tile.entityId) : undefined);
  const press = () => {
    if (opensSheet(tile)) return props.onOpen(tile.entityId);
    if (!conn || busy) return;
    const p = tapAction(conn, tile);
    if (!p) return;
    setBusy(true);
    p.catch(() => {}).finally(() => setTimeout(() => setBusy(false), 300));
  };
  if (mini) {
    const t = miniText(mini, tile.name);
    return (
      <div class="cats-ctl is-on is-mini">
        <button type="button" class="cats-ctl-main" onClick={() => props.onOpen(tile.entityId)} aria-label={`${tile.name}: open the player`}>
          <MiniArt mini={mini} class="cats-ctl-icon" />
          <span class="cats-ctl-name">{t.title}</span>
          <span class="cats-ctl-state">{t.sub}</span>
        </button>
        <MiniProgress mini={mini} />
        <MiniTransport mini={mini} class="cats-ctl-steps" />
      </div>
    );
  }
  return (
    <div class={`cats-ctl ${tile.active ? "is-on" : ""} ${tile.unavailable ? "is-off" : ""} ${busy ? "is-busy" : ""}`}>
      <button
        type="button"
        class={`cats-ctl-main ${tile.kind === "light" ? "lt-pressable" : ""}`}
        {...longPress.handlers}
        onClick={() => !longPress.consumed() && press()}
        disabled={tile.kind === "readonly" || tile.unavailable}>
        <span class="cats-ctl-icon">
          <ControlIcon domain={tile.domain} dim={!tile.active && tile.kind !== "activate" && tile.kind !== "readonly"} size="2.2rem" />
        </span>
        <span class="cats-ctl-name">{tile.name}</span>
        <span class="cats-ctl-state">
          {tileValue(tile)}
        </span>
      </button>
      {tile.kind === "light" && tile.active && tile.brightness !== null && conn && (
        <div class="cats-ctl-steps">
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! - 25)}>-</button>
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! + 25)}>+</button>
        </div>
      )}
      {tile.kind === "climate" && tile.target !== null && conn && (
        <div class="cats-ctl-steps">
          <button type="button" onClick={() => nudgeTemperature(conn, tile, -1)}>-</button>
          <span>{tile.target}°</span>
          <button type="button" onClick={() => nudgeTemperature(conn, tile, 1)}>+</button>
        </div>
      )}
      {tile.kind === "cover" && conn && <CoverButtons tile={tile} conn={conn} class="cats-ctl-steps" />}
      {rangeText(tile) && (
        <div class="cats-ctl-steps">
          <button type="button" class="ctl-range" onClick={() => props.onOpen(tile.entityId)}>{rangeText(tile)}</button>
        </div>
      )}
    </div>
  );
}

export function CatsDashboard(props: ThemeProps) {
  const { config, conn, entities, status, epoch } = props;
  const now = useNow();
  const agenda = useDisplayAgenda(conn, config, epoch);
  const eventDetails = useEventDetails();
  const list = useDisplayTasks(props.id, config);
  const { fresh, confirm } = useNewTasks(props.id, list.tasks);
  const weatherAlerts = parseWeatherAlerts(config.display.weatherAlertsEntity ? entities[config.display.weatherAlertsEntity] : undefined);
  const alertDetails = useWeatherAlertDetails(weatherAlerts);
  const sheet = useControlSheet();
  const media: MediaContext = { displayId: props.id, entities, maPlayers: props.maPlayers, conn };
  const tiles = displayTiles(config.display, entities, props.maPlayers);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [hop, setHop] = useState(0);
  const [party, setParty] = useState(false);

  const onComplete = (el: HTMLElement, all: boolean) => {
    const r = el.getBoundingClientRect();
    const b = { id: Date.now(), x: r.left + 28, y: r.top + r.height / 2 };
    setBursts((list) => [...list, b]);
    setTimeout(() => setBursts((list) => list.filter((x) => x.id !== b.id)), 1100);
    setHop(b.id);
    if (all) setParty(true);
  };
  const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const [hh, mm] = time.split(":");

  const banners = props.alerts.length > 0 && (
    <div class="cats-alerts" role="alert">
      {props.alerts.map((a) => (
        <p key={a.ruleId} class={`cats-alert cats-alert--${a.severity}`}>
          <Heart size="1.3rem" color={a.severity === "critical" ? "#ff5a6e" : "#ffd54a"} /> {a.message}
        </p>
      ))}
    </div>
  );

  return (
    <div class={`cats ${props.dark ? "cats--dark" : ""} ${hop ? "is-hopping" : ""}`} onAnimationEnd={(e) => e.target === e.currentTarget && setHop(0)}>
      <CatWorld />
      <header class="cats-head">
        <div class="cats-name">
          <Paw size="1.2em" color="#ff9db5" class="cats-wiggle" />
          <span>{dashboardTitle(config.display, config.display.name)}</span>
        </div>
        <div class="cats-clock">
          {mm !== undefined ? (
            <>
              {hh}
              <span class="cats-colon">:</span>
              {mm}
            </>
          ) : (
            time
          )}
        </div>
        <div class="cats-date">{now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</div>
      </header>

      {banners}

      <main class="cats-main">
        <WeatherCard config={config} conn={conn} entities={entities} alertTap={alertDetails.tap} />
        <TaskCard list={list} onComplete={onComplete} />
        <ScheduleCard
          agenda={agenda}
          hasCalendars={config.display.calendars.length > 0}
          now={now}
          showLocation={config.display.showEventLocation}
          tap={eventDetails.tap}
        />
      </main>

      {tiles.length > 0 && (
        <nav class="cats-controls">
          {tiles.map((t) => (
            <ControlButton key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} media={media} />
          ))}
        </nav>
      )}

      {eventDetails.open && <EventDetails event={eventDetails.open} entities={entities} onClose={eventDetails.close} />}
      {alertDetails.open && <WeatherAlertDetails alert={alertDetails.open} onClose={alertDetails.close} />}
      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
      <Bursts bursts={bursts} />
      {party && <Purrfect onDone={() => setParty(false)} />}

      {fresh.length > 0 && <CatsNewTasks tasks={fresh} onConfirm={confirm} alerts={banners} />}

      {status.state !== "connected" && (
        <div class="cats-conn">{status.state === "connecting" ? "Connecting..." : status.message}</div>
      )}
    </div>
  );
}
