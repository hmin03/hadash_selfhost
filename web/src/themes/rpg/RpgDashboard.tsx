import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { agendaDayLabel, agendaDaysToShow, type Agenda } from "../../../../shared/calendar.js";
import { dashboardTitle, type PublicDisplayConfig } from "../../../../shared/types.js";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon, type ForecastDay } from "../../../../shared/weather.js";
import { nudgeTemperature, setBrightness, opensSheet, rangeText, tapAction, displayTiles, tileValue, type Tile } from "../../display/controls.js";
import { RpgNewTasks } from "./NewTasks.js";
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
import { Bursts, DarkWorld, LevelUp, type Burst } from "./effects.js";
import { ControlSprite, HEART, Pixel, WeatherSprite } from "./pixels.js";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/700.css";
import "./rpg.css";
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

function Box(props: { title?: string; class?: string; children: preact.ComponentChildren }) {
  return (
    <section class={`rpg-box ${props.class ?? ""}`}>
      {props.title && <h2 class="rpg-box-title">{props.title}</h2>}
      {props.children}
    </section>
  );
}

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

function weatherLines(entity: HassEntities[string] | undefined, today: ForecastDay | undefined): string {
  if (!entity || entity.state === "unavailable") return "* The sky is a mystery right now.";
  const temp = round(entity.attributes.temperature);
  const unit = (entity.attributes.temperature_unit as string | undefined) ?? "°";
  const label = CONDITION_LABEL[entity.state] ?? entity.state;
  const lines = [`* It's ${temp ?? "?"}${unit.startsWith("°") ? "°" : unit} and ${label}.`];
  if (today && (today.temperature !== undefined || today.templow !== undefined)) {
    lines.push(`* High ${round(today.temperature) ?? "?"}°, low ${round(today.templow) ?? "?"}°.`);
  }
  if (today?.precipitation_probability && today.precipitation_probability >= 40) {
    lines.push(`* ${Math.round(today.precipitation_probability)}% chance of rain. Bring a hood!`);
  }
  return lines.join("\n");
}

function WeatherBox(props: { config: PublicDisplayConfig; conn: Connection | null; entities: HassEntities; alertTap: WeatherAlertTap }) {
  const { weatherEntity, weatherAlertsEntity } = props.config.display;
  const entity = weatherEntity ? props.entities[weatherEntity] : undefined;
  const forecast = useForecast(props.conn, weatherEntity);
  const hourly = useForecast(props.conn, props.config.display.showHourly ? weatherEntity : "", "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 6);
  const text = useTypewriter(weatherLines(entity, forecast[0]));
  const alerts = parseWeatherAlerts(weatherAlertsEntity ? props.entities[weatherAlertsEntity] : undefined);

  if (!weatherEntity) {
    return (
      <Box title="WEATHER" class="rpg-weather">
        <p class="rpg-dim">* Pick a weather entity in /admin.</p>
      </Box>
    );
  }
  return (
    <Box title="WEATHER" class="rpg-weather wxfx-host">
      <WeatherFx condition={entity?.state} night={isNightFromSun(props.entities)} look="pixel" />
      <div class="rpg-weather-now">
        <WeatherSprite icon={weatherIcon(entity?.state)} size="5.5rem" class="rpg-float" />
        <div class="rpg-temp">{round(entity?.attributes.temperature) ?? "--"}°</div>
      </div>
      <p class="rpg-say">{text}</p>
      {alerts.length > 0 && (
        <div class="rpg-weather-alerts">
          {alerts.slice(0, 2).map((a) => (
            <p key={a.title} {...props.alertTap(a)} class={`rpg-warn rpg-warn--${a.severity} ev-tap`}>* ! {a.title}</p>
          ))}
        </div>
      )}
      {hours.length > 0 && (
        <div class="rpg-hourly">
          {hours.map((h) => (
            <div key={h.datetime} class="rpg-hour">
              <span class="rpg-dim">{hourLabel(h.datetime, now).toUpperCase()}</span>
              <WeatherSprite icon={weatherIcon(h.condition)} size="1.6rem" />
              <span>{round(h.temperature) ?? "-"}°</span>
              {(h.precipitation_probability ?? 0) >= 20 && <span class="rpg-rain">{Math.round(h.precipitation_probability!)}%</span>}
            </div>
          ))}
        </div>
      )}
      <div class="rpg-forecast">
        {forecast.slice(1, 5).map((d) => (
          <div key={d.datetime} class="rpg-fday">
            <span>{new Date(d.datetime).toLocaleDateString([], { weekday: "short" }).toUpperCase()}</span>
            <WeatherSprite icon={weatherIcon(d.condition)} size="2.2rem" />
            <span>
              {round(d.temperature) ?? "-"}°<span class="rpg-dim">/{round(d.templow) ?? "-"}°</span>
            </span>
          </div>
        ))}
      </div>
    </Box>
  );
}

function QuestBox(props: { list: DisplayTasks; onComplete: (el: HTMLElement, all: boolean) => void }) {
  const { enabled, tasks, error, toggle } = props.list;
  const details = useTaskDetails();
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  const sorted = useMemo(() => [...(tasks ?? [])].sort((a, b) => Number(a.done) - Number(b.done)), [tasks]);
  const done = sorted.filter((t) => t.done).length;
  const cursor = sorted.find((t) => !t.done)?.id;

  const openTask = details.openId === null ? undefined : sorted.find((t) => t.id === details.openId);

  const onToggle = (t: Task, el: HTMLElement) => {
    toggle(t);
    if (!t.done) {
      props.onComplete(el, done + 1 === sorted.length);
      setToast(done + 1 === sorted.length ? "* ALL QUESTS COMPLETE! LEVEL UP!" : "* Quest complete! +10 XP");
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(""), 3500);
    }
  };

  return (
    <>
      <Box title="QUESTS" class="rpg-quests">
        {!enabled ? (
          <p class="rpg-dim">* No quest log yet. Choose a Vikunja project in /admin.</p>
        ) : tasks === null ? (
          <p class="rpg-dim">{error ? `* ${error}` : "* Loading quests..."}</p>
        ) : sorted.length === 0 ? (
          <p class="rpg-say">* No quests today. Go have an adventure!</p>
        ) : (
          <>
            <div class="rpg-xp">
              <span>XP</span>
              <div class="rpg-bar">
                <div class="rpg-bar-fill" style={{ width: `${(done / sorted.length) * 100}%` }} />
              </div>
              <span>
                {done}/{sorted.length}
              </span>
            </div>
            <ul class="rpg-quest-list">
              {sorted.map((t) => (
                <li key={t.id}>
                  <button type="button" class={`rpg-quest ${t.done ? "is-done" : ""}`} onClick={() => details.show(t)} aria-haspopup="dialog">
                    <span class="rpg-cursor">{t.id === cursor ? <Pixel rows={HEART} size="1.1rem" class="rpg-beat" /> : t.done ? "✓" : ""}</span>
                    <span class="rpg-quest-title">{t.title}</span>
                    {!t.done && <DueChip due={t.due} class="rpg-due" upper />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {toast && <p class="rpg-toast">{toast}</p>}
      </Box>
      {openTask && <TaskDetails task={openTask} onToggle={onToggle} onClose={details.close} completeLabel="Complete quest" reopenLabel="Reopen quest" />}
    </>
  );
}

function ScheduleBox(props: {
  agenda: Agenda | null;
  hasCalendars: boolean;
  now: Date;
  showLocation: boolean;
  tap: EventTap;
}) {
  const days = props.agenda ? agendaDaysToShow(props.agenda) : [];
  return (
    <Box title="SCHEDULE" class="rpg-schedule">
      {!props.hasCalendars ? (
        <p class="rpg-dim">* Choose calendars in /admin.</p>
      ) : props.agenda === null ? (
        <p class="rpg-dim">* Checking the calendar...</p>
      ) : (
        <div class="rpg-days">
        <EventSpans spans={props.agenda.spans} showLocation={props.showLocation} tap={props.tap} class="rpg-day" whenClass="rpg-when" />
        {days.map((d) => (
          <div key={d.date.getTime()} class="rpg-day">
            <h3>{agendaDayLabel(d.date, props.now).toUpperCase()}</h3>
            {d.events.length === 0 ? (
              <p class="rpg-dim">* Nothing planned.</p>
            ) : (
              <ul>
                {d.events.slice(0, 5).map((e) => (
                  <li key={`${e.title}-${e.start.getTime()}`} {...props.tap(e)} class="ev-tap">
                    <span class="rpg-when">
                      {e.allDay ? "ALL DAY" : e.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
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
    </Box>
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
      <div class="rpg-ctl is-on is-mini">
        <button type="button" class="rpg-ctl-main" onClick={() => props.onOpen(tile.entityId)} aria-label={`${tile.name}: open the player`}>
          <MiniArt mini={mini} />
          <span class="rpg-ctl-name">{t.title}</span>
          <span class="rpg-ctl-state">{t.sub}</span>
        </button>
        <MiniProgress mini={mini} />
        <MiniTransport mini={mini} class="rpg-ctl-steps" />
      </div>
    );
  }
  return (
    <div class={`rpg-ctl ${tile.active ? "is-on" : ""} ${tile.unavailable ? "is-off" : ""} ${busy ? "is-busy" : ""}`}>
      <button
        type="button"
        class={`rpg-ctl-main ${tile.kind === "light" ? "lt-pressable" : ""}`}
        {...longPress.handlers}
        onClick={() => !longPress.consumed() && press()}
        disabled={tile.kind === "readonly" || tile.unavailable}>
        <ControlSprite domain={tile.domain} dim={!tile.active && tile.kind !== "activate" && tile.kind !== "readonly"} size="2.4rem" />
        <span class="rpg-ctl-name">{tile.name}</span>
        <span class="rpg-ctl-state">
          {tileValue(tile)}
        </span>
      </button>
      {tile.kind === "light" && tile.active && tile.brightness !== null && conn && (
        <div class="rpg-ctl-steps">
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! - 25)}>-</button>
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! + 25)}>+</button>
        </div>
      )}
      {tile.kind === "climate" && tile.target !== null && conn && (
        <div class="rpg-ctl-steps">
          <button type="button" onClick={() => nudgeTemperature(conn, tile, -1)}>-</button>
          <span>{tile.target}°</span>
          <button type="button" onClick={() => nudgeTemperature(conn, tile, 1)}>+</button>
        </div>
      )}
      {tile.kind === "cover" && conn && <CoverButtons tile={tile} conn={conn} class="rpg-ctl-steps" />}
      {rangeText(tile) && (
        <div class="rpg-ctl-steps">
          <button type="button" class="ctl-range" onClick={() => props.onOpen(tile.entityId)}>{rangeText(tile)}</button>
        </div>
      )}
    </div>
  );
}

export function RpgDashboard(props: ThemeProps) {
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
  const [shake, setShake] = useState(0);
  const [levelUp, setLevelUp] = useState(false);

  const onComplete = (el: HTMLElement, all: boolean) => {
    const r = el.getBoundingClientRect();
    const b = { id: Date.now(), x: r.left + 24, y: r.top + r.height / 2 };
    setBursts((list) => [...list, b]);
    setTimeout(() => setBursts((list) => list.filter((x) => x.id !== b.id)), 900);
    setShake(b.id);
    if (all) setLevelUp(true);
  };
  const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const [hh, mm] = time.split(":");

  const banners = props.alerts.length > 0 && (
    <div class="rpg-alerts" role="alert">
      {props.alerts.map((a) => (
        <p key={a.ruleId} class={`rpg-alert rpg-alert--${a.severity}`}>
          <Pixel rows={HEART} size="1rem" /> {a.message}
        </p>
      ))}
    </div>
  );

  return (
    <div class={`rpg ${props.dark ? "" : "rpg--light"} ${shake ? "is-shaking" : ""}`} onAnimationEnd={(e) => e.target === e.currentTarget && setShake(0)}>
      <DarkWorld />
      <header class="rpg-head">
        <div class="rpg-name">
          <span>{dashboardTitle(config.display, config.display.name)}</span>
          <span class="rpg-lv">LV {now.getDate()}</span>
        </div>
        <div class="rpg-clock">
          {mm !== undefined ? (
            <>
              {hh}
              <span class="rpg-colon">:</span>
              {mm}
            </>
          ) : (
            time
          )}
        </div>
        <div class="rpg-date">{now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }).toUpperCase()}</div>
      </header>

      {banners}

      <main class="rpg-main">
        <WeatherBox config={config} conn={conn} entities={entities} alertTap={alertDetails.tap} />
        <QuestBox list={list} onComplete={onComplete} />
        <ScheduleBox
          agenda={agenda}
          hasCalendars={config.display.calendars.length > 0}
          now={now}
          showLocation={config.display.showEventLocation}
          tap={eventDetails.tap}
        />
      </main>

      {tiles.length > 0 && (
        <nav class="rpg-controls">
          {tiles.map((t) => (
            <ControlButton key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} media={media} />
          ))}
        </nav>
      )}

      {eventDetails.open && <EventDetails event={eventDetails.open} entities={entities} onClose={eventDetails.close} />}
      {alertDetails.open && <WeatherAlertDetails alert={alertDetails.open} onClose={alertDetails.close} />}
      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
      <Bursts bursts={bursts} />
      {levelUp && <LevelUp onDone={() => setLevelUp(false)} />}

      {fresh.length > 0 && <RpgNewTasks tasks={fresh} onConfirm={confirm} alerts={banners} />}

      {status.state !== "connected" && (
        <div class="rpg-conn">{status.state === "connecting" ? "* Connecting..." : `* ${status.message}`}</div>
      )}
    </div>
  );
}
