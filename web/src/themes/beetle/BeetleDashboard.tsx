import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useMemo, useState } from "preact/hooks";
import { agendaDayLabel, agendaDaysToShow, type Agenda } from "../../../../shared/calendar.js";
import { dashboardTitle, type PublicDisplayConfig } from "../../../../shared/types.js";
import { CONDITION_LABEL, hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../../../../shared/weather.js";
import { nudgeTemperature, setBrightness, opensSheet, rangeText, tapAction, displayTiles, tileValue, type Tile } from "../../display/controls.js";
import { BeetleNewTasks } from "./NewTasks.js";
import { DueChip } from "../../display/DueChip.js";
import { EventDetails, EventLabel, EventSpans, useEventDetails, type EventTap } from "../../display/EventDetails.js";
import { CoverButtons } from "../../display/CoverButtons.js";
import { ControlSheet, useControlSheet } from "../../display/ControlSheet.js";
import { useLongPress } from "../../display/longPress.js";
import { TaskDetails, useTaskDetails } from "../../display/TaskDetails.js";
import { WeatherAlertDetails, useWeatherAlertDetails, type WeatherAlertTap } from "../../display/WeatherAlertDetails.js";
import { MiniArt, MiniProgress, MiniTransport, miniText, useMini, type MediaContext } from "../../display/MiniPlayer.js";
import { useDisplayAgenda, useForecast, useDisplayTasks, useNow, type DisplayTasks } from "../../display/data.js";
import { ControlGlyph, WeatherGlyph } from "../../display/icons.js";
import { useNewTasks } from "../../display/NewTasks.js";
import type { ThemeProps } from "../../display/theme.js";
import { BeetleArt, StageArt, stageFor } from "./art.js";
import { beetleOfTheDay, type BeetleFact, type DailyBeetle } from "./facts.js";
import "@fontsource/caveat/600.css";
import "@fontsource/caveat/700.css";
import "@fontsource/fredoka/400.css";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "./beetle.css";
import { WeatherFx, isNightFromSun } from "../../display/WeatherFx.js";

const round = (n: unknown) => (typeof n === "number" ? Math.round(n) : null);

function Page(props: { title: string; class?: string; children: preact.ComponentChildren }) {
  return (
    <section class={`bt-page ${props.class ?? ""}`}>
      <h2 class="bt-h">{props.title}</h2>
      {props.children}
    </section>
  );
}

function BeetleOfTheDay({ daily, onOpen }: { daily: DailyBeetle; onOpen: () => void }) {
  const { beetle, fact } = daily;
  return (
    <Page title="Beetle of the day" class="bt-specimen">
      <button type="button" class="bt-specimen-tap" onClick={onOpen} aria-label={`More about the ${beetle.name}`}>
        <div class="bt-pin">
          <BeetleArt beetle={beetle} class="bt-beetle-art" />
        </div>
        <div class="bt-label">
          <div class="bt-name">{beetle.name}</div>
          <div class="bt-latin">{beetle.latin}</div>
        </div>
        <dl class="bt-notes">
          <dt>Size</dt>
          <dd>{beetle.size}</dd>
          <dt>Lives in</dt>
          <dd>{beetle.home}</dd>
        </dl>
        <p class="bt-fact">{fact}</p>
        <span class="bt-more">Tap to learn more</span>
      </button>
    </Page>
  );
}

/** Full field-guide page for the beetle of the day. Closes on tap or after a minute. */
function BeetleDetails({ beetle, onClose }: { beetle: BeetleFact; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 60_000);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <div class="bt-sheet-backdrop" onClick={onClose}>
      <article class="bt-sheet" role="dialog" aria-label={beetle.name}>
        <button type="button" class="bt-sheet-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <div class="bt-sheet-art">
          <BeetleArt beetle={beetle} class="bt-beetle-art" />
          <div class="bt-label">
            <div class="bt-name">{beetle.name}</div>
            <div class="bt-latin">{beetle.latin}</div>
          </div>
        </div>
        <div class="bt-sheet-text">
          <h2 class="bt-h">Field notes</h2>
          <dl class="bt-notes">
            <dt>Size</dt>
            <dd>{beetle.size}</dd>
            <dt>Lives in</dt>
            <dd>{beetle.home}</dd>
            <dt>Eats</dt>
            <dd>{beetle.diet}</dd>
            <dt>Grubs</dt>
            <dd>{beetle.grub}</dd>
            <dt>Adults live</dt>
            <dd>{beetle.adultLife}</dd>
          </dl>
          <h3 class="bt-h bt-h-sm">Did you know?</h3>
          <ul class="bt-facts">
            {beetle.facts.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      </article>
    </div>
  );
}

function Specimens(props: { list: DisplayTasks; config: PublicDisplayConfig; beetle: BeetleFact }) {
  const { enabled, tasks, error, toggle } = props.list;
  const details = useTaskDetails();
  const sorted = useMemo(() => [...(tasks ?? [])].sort((a, b) => Number(a.done) - Number(b.done)), [tasks]);
  const openTask = details.openId === null ? undefined : sorted.find((t) => t.id === details.openId);
  const done = sorted.filter((t) => t.done).length;
  const stage = stageFor(done, sorted.length);
  const left = sorted.length - done;
  const stageText =
    stage === "egg"
      ? "A new egg! Finish a task to help it hatch."
      : stage === "larva"
        ? `Your grub is growing! ${left} more to go.`
        : stage === "pupa"
          ? `It's a pupa now. Just ${left} more!`
          : `Your ${props.beetle.name} hatched! All done today.`;

  return (
    <>
      <Page title={props.config.display.taskDays > 1 ? "Upcoming tasks" : "Today's tasks"} class="bt-tasks">
        {!enabled ? (
          <p class="bt-muted">No task list yet. Choose a Vikunja project in /admin.</p>
        ) : tasks === null ? (
          <p class="bt-muted">{error || "Looking for tasks…"}</p>
        ) : sorted.length === 0 ? (
          <p class="bt-muted">No tasks today. Go explore!</p>
        ) : (
          <>
            <div class="bt-growth">
              {stage === "adult" ? <BeetleArt beetle={props.beetle} class="bt-stage-art" /> : <StageArt stage={stage} class="bt-stage-art" />}
              <div>
                <div class="bt-stage-name">{stage === "adult" ? "Adult" : stage[0]!.toUpperCase() + stage.slice(1)}</div>
                <p>{stageText}</p>
                <div class="bt-steps">
                  {(["egg", "larva", "pupa", "adult"] as const).map((s) => (
                    <span key={s} class={`bt-step ${s === stage ? "is-now" : ""}`} />
                  ))}
                </div>
              </div>
            </div>
            <ul class="bt-checklist">
              {sorted.map((t) => (
                <li key={t.id}>
                  <button type="button" class={t.done ? "is-done" : ""} onClick={() => details.show(t)} aria-haspopup="dialog">
                    <span class="bt-box">{t.done ? "✓" : ""}</span>
                    <span class="bt-task">{t.title}</span>
                    {!t.done && <DueChip due={t.due} class="bt-due" />}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Page>
      {openTask && <TaskDetails task={openTask} onToggle={(t) => toggle(t)} onClose={details.close} completeLabel="Done!" />}
    </>
  );
}

function FieldConditions(props: { conn: Connection | null; entities: HassEntities; config: PublicDisplayConfig; alertTap: WeatherAlertTap }) {
  const { weatherEntity, weatherAlertsEntity } = props.config.display;
  const entity = weatherEntity ? props.entities[weatherEntity] : undefined;
  const forecast = useForecast(props.conn, weatherEntity);
  const hourly = useForecast(props.conn, props.config.display.showHourly ? weatherEntity : "", "hourly");
  const now = useNow(60_000);
  const hours = upcomingHours(hourly, now, 6);
  const alerts = parseWeatherAlerts(weatherAlertsEntity ? props.entities[weatherAlertsEntity] : undefined);
  const today = forecast[0];
  return (
    <Page title="Field conditions" class="bt-weather wxfx-host">
      {weatherEntity && <WeatherFx condition={entity?.state} night={isNightFromSun(props.entities)} look="cartoon" />}
      {!weatherEntity ? (
        <p class="bt-muted">Choose a weather entity in /admin.</p>
      ) : (
        <>
          <div class="bt-wx-now">
            <WeatherGlyph icon={weatherIcon(entity?.state)} class="bt-wx-icon" />
            <div>
              <div class="bt-wx-temp">{round(entity?.attributes.temperature) ?? "--"}°</div>
              <div class="bt-wx-cond">{CONDITION_LABEL[entity?.state ?? ""] ?? entity?.state}</div>
            </div>
            {today && (
              <div class="bt-wx-hilo">
                <span>high {round(today.temperature) ?? "-"}°</span>
                <span>low {round(today.templow) ?? "-"}°</span>
              </div>
            )}
          </div>
          {alerts.map((a) => (
            <p key={a.title} {...props.alertTap(a)} class={`bt-alert bt-alert--${a.severity} ev-tap`}>⚠ {a.title}</p>
          ))}
          {hours.length > 0 && (
            <div class="bt-hourly">
              {hours.map((h) => (
                <div key={h.datetime}>
                  <span class="bt-hour">{hourLabel(h.datetime, now)}</span>
                  <WeatherGlyph icon={weatherIcon(h.condition)} class="bt-hr-icon" />
                  <span>{round(h.temperature) ?? "-"}°</span>
                  {(h.precipitation_probability ?? 0) >= 20 && <span class="bt-rain">{Math.round(h.precipitation_probability!)}%</span>}
                </div>
              ))}
            </div>
          )}
          <div class="bt-forecast">
            {forecast.slice(1, 5).map((d) => (
              <div key={d.datetime}>
                <span>{new Date(d.datetime).toLocaleDateString([], { weekday: "short" })}</span>
                <WeatherGlyph icon={weatherIcon(d.condition)} class="bt-fc-icon" />
                <span>
                  {round(d.temperature) ?? "-"}°/{round(d.templow) ?? "-"}°
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </Page>
  );
}

function Expeditions(props: {
  agenda: Agenda | null;
  hasCalendars: boolean;
  now: Date;
  showLocation: boolean;
  tap: EventTap;
}) {
  const days = props.agenda ? agendaDaysToShow(props.agenda) : [];
  return (
    <Page title="Expeditions" class="bt-cal">
      {!props.hasCalendars ? (
        <p class="bt-muted">Choose calendars in /admin.</p>
      ) : props.agenda === null ? (
        <p class="bt-muted">Checking the calendar…</p>
      ) : (
        <>
          <EventSpans spans={props.agenda.spans} showLocation={props.showLocation} tap={props.tap} class="bt-day" whenClass="bt-when" />
          {days.map((d) => (
            <div key={d.date.getTime()} class="bt-day">
              <h3>{agendaDayLabel(d.date, props.now)}</h3>
              {d.events.length === 0 ? (
                <p class="bt-muted">Nothing planned</p>
              ) : (
                <ul>
                  {d.events.slice(0, 4).map((e) => (
                    <li key={`${e.title}-${e.start.getTime()}`} {...props.tap(e)} class="ev-tap">
                      <span class="bt-when">{e.allDay ? "all day" : e.start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                      <EventLabel event={e} showLocation={props.showLocation} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </>
      )}
    </Page>
  );
}

function Tag(props: { tile: Tile; conn: Connection | null; onOpen: (entityId: string) => void; media?: MediaContext }) {
  const { tile, conn } = props;
  const mini = useMini(tile, props.media);
  const [busy, setBusy] = useState(false);
  // Lights: a long press opens the light controls sheet.
  const longPress = useLongPress(tile.kind === "light" ? () => props.onOpen(tile.entityId) : undefined);
  const press = () => {
    if (opensSheet(tile)) return props.onOpen(tile.entityId);
    if (!conn) return;
    const p = tapAction(conn, tile);
    if (!p) return;
    setBusy(true);
    p.catch(() => {}).finally(() => setTimeout(() => setBusy(false), 250));
  };
  const value = tileValue(tile);
  if (mini) {
    const t = miniText(mini, tile.name);
    return (
      <div class="bt-tag is-on is-mini">
        <span class="bt-tag-hole" />
        <button type="button" class="bt-tag-main" onClick={() => props.onOpen(tile.entityId)} aria-label={`${tile.name}: open the player`}>
          <MiniArt mini={mini} />
          <span class="bt-tag-text">
            <span class="bt-tag-name">{t.title}</span>
            <span class="bt-tag-state">{t.sub}</span>
          </span>
        </button>
        <MiniProgress mini={mini} />
        <MiniTransport mini={mini} class="bt-tag-steps" />
      </div>
    );
  }
  return (
    <div class={`bt-tag ${tile.active ? "is-on" : ""} ${tile.unavailable ? "is-off" : ""} ${busy ? "is-busy" : ""}`}>
      <span class="bt-tag-hole" />
      <button
        type="button"
        class={`bt-tag-main ${tile.kind === "light" ? "lt-pressable" : ""}`}
        {...longPress.handlers}
        onClick={() => !longPress.consumed() && press()}
        disabled={tile.kind === "readonly" || tile.unavailable}>
        <ControlGlyph domain={tile.domain} class="bt-tag-icon" />
        <span class="bt-tag-text">
          <span class="bt-tag-name">{tile.name}</span>
          {value && <span class="bt-tag-state">{value}</span>}
        </span>
      </button>
      {tile.kind === "light" && tile.active && tile.brightness !== null && conn && (
        <span class="bt-tag-steps">
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! - 25)}>−</button>
          <button type="button" onClick={() => setBrightness(conn, tile, tile.brightness! + 25)}>+</button>
        </span>
      )}
      {tile.kind === "climate" && tile.target !== null && conn && (
        <span class="bt-tag-steps">
          <button type="button" onClick={() => nudgeTemperature(conn, tile, -1)}>−</button>
          <span>{tile.target}°</span>
          <button type="button" onClick={() => nudgeTemperature(conn, tile, 1)}>+</button>
        </span>
      )}
      {tile.kind === "cover" && conn && <CoverButtons tile={tile} conn={conn} class="bt-tag-steps" as="span" />}
      {rangeText(tile) && (
        <span class="bt-tag-steps">
          <button type="button" class="ctl-range" onClick={() => props.onOpen(tile.entityId)}>{rangeText(tile)}</button>
        </span>
      )}
    </div>
  );
}

export function BeetleDashboard(props: ThemeProps) {
  const { config, conn, entities, epoch, status } = props;
  const now = useNow();
  const daily = beetleOfTheDay(now);
  const beetle = daily.beetle;
  const [details, setDetails] = useState(false);
  const closeDetails = useMemo(() => () => setDetails(false), []);
  const agenda = useDisplayAgenda(conn, config, epoch);
  const eventDetails = useEventDetails();
  const list = useDisplayTasks(props.id, config);
  const { fresh, confirm } = useNewTasks(props.id, list.tasks);
  const weatherAlerts = parseWeatherAlerts(config.display.weatherAlertsEntity ? entities[config.display.weatherAlertsEntity] : undefined);
  const alertDetails = useWeatherAlertDetails(weatherAlerts);
  const sheet = useControlSheet();
  const media: MediaContext = { displayId: props.id, entities, maPlayers: props.maPlayers, conn };
  const tiles = displayTiles(config.display, entities, props.maPlayers);

  const banners = props.alerts.length > 0 && (
    <div class="bt-banners" role="alert">
      {props.alerts.map((a) => (
        <div key={a.ruleId} class={`bt-banner bt-banner--${a.severity}`}>
          Specimen alert: {a.message}
        </div>
      ))}
    </div>
  );

  return (
    <div class={`bt ${props.dark ? "bt--dark" : ""}`}>
      <header class="bt-head">
        <h1>{dashboardTitle(config.display, `${config.display.name}'s Field Journal`)}</h1>
        <div class="bt-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="bt-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
      </header>

      {banners}

      <main class="bt-main">
        <BeetleOfTheDay daily={daily} onOpen={() => setDetails(true)} />
        <Specimens list={list} config={config} beetle={beetle} />
        <div class="bt-col">
          <FieldConditions conn={conn} entities={entities} config={config} alertTap={alertDetails.tap} />
          <Expeditions
          agenda={agenda}
          hasCalendars={config.display.calendars.length > 0}
          now={now}
          showLocation={config.display.showEventLocation}
          tap={eventDetails.tap}
        />
        </div>
      </main>

      {tiles.length > 0 && (
        <nav class="bt-tags">
          {tiles.map((t) => (
            <Tag key={t.entityId} tile={t} conn={conn} onOpen={sheet.show} media={media} />
          ))}
        </nav>
      )}

      {eventDetails.open && <EventDetails event={eventDetails.open} entities={entities} onClose={eventDetails.close} />}
      {alertDetails.open && <WeatherAlertDetails alert={alertDetails.open} onClose={alertDetails.close} />}
      {sheet.open && <ControlSheet displayId={props.id} entityId={sheet.open} tiles={tiles} entities={entities} maPlayers={props.maPlayers} conn={conn} onClose={sheet.close} />}
      {details && <BeetleDetails beetle={beetle} onClose={closeDetails} />}

      {fresh.length > 0 && <BeetleNewTasks beetle={beetle} tasks={fresh} onConfirm={confirm} alerts={banners} />}

      {status.state !== "connected" && <div class="bt-conn">{status.state === "connecting" ? "Connecting…" : status.message}</div>}
    </div>
  );
}
