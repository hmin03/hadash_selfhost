import type { HassEntities } from "home-assistant-js-websocket";
import { useCallback, useEffect, useState } from "preact/hooks";
import { describeWhen, spanLabel, type AgendaEvent } from "../../../shared/calendar.js";
import { formatDrive, TRAVEL_PROVIDER_NAME } from "../../../shared/travel.js";
import { CarIcon } from "./icons.js";
import "./event-details.css";

export interface TapProps {
  role: "button";
  tabIndex: number;
  onClick: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

export type EventTap = (event: AgendaEvent) => TapProps;

/** Which event's details are open, if any. */
export function useEventDetails(): { open: AgendaEvent | null; close: () => void; tap: EventTap } {
  const [open, setOpen] = useState<AgendaEvent | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return {
    open,
    close,
    /** Props that make a list row open the details when tapped. Give the row the ev-tap class too. */
    tap: (event: AgendaEvent) => ({
      role: "button" as const,
      tabIndex: 0,
      onClick: () => setOpen(event),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setOpen(event);
        }
      },
    }),
  };
}

/** An event title with its location and drive time under it, when shown and known. */
export function EventLabel(props: { event: AgendaEvent; showLocation: boolean; class?: string }) {
  const { event } = props;
  return (
    <span class={`ev-label ${props.class ?? ""}`}>
      <span class="ev-title">{event.title}</span>
      {props.showLocation && event.location && <span class="ev-loc">{event.location}</span>}
      {event.drive && (
        <span class={`ev-drive ${event.drive.traffic ? `ev-drive--${event.drive.traffic}` : ""}`}>
          <CarIcon /> {formatDrive(event.drive.minutes)} drive
        </span>
      )}
    </span>
  );
}

/** Multi-day events, each once with its dates, for the top of a calendar panel. */
export function EventSpans(props: { spans: AgendaEvent[]; showLocation: boolean; tap: EventTap; class: string; whenClass: string }) {
  if (props.spans.length === 0) return null;
  return (
    <div class={`ev-spans ${props.class}`}>
      <ul>
        {props.spans.map((e) => (
          <li key={`${e.title}-${e.start.getTime()}`} {...props.tap(e)} class="ev-tap is-allday">
            <span class={`ev-span-when ${props.whenClass}`}>{spanLabel(e)}</span>
            <EventLabel event={e} showLocation={props.showLocation} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Full details for one calendar event. Closes on a tap outside, on the close
 * button, or after a minute so the tablet goes back to the dashboard.
 */
export function EventDetails(props: { event: AgendaEvent; entities: HassEntities; onClose: () => void }) {
  const { event, onClose } = props;
  useEffect(() => {
    const t = setTimeout(onClose, 60_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [event, onClose]);
  const calendarName = props.entities[event.calendar]?.attributes.friendly_name;
  return (
    <div class="ev-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article class="ev-sheet" role="dialog" aria-modal="true" aria-label={event.title}>
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title">{event.title}</h2>
        <dl class="ev-facts">
          <dt>When</dt>
          <dd>{describeWhen(event)}</dd>
          {event.location && (
            <>
              <dt>Where</dt>
              <dd>{event.location}</dd>
            </>
          )}
          {event.drive && (
            <>
              <dt>Drive</dt>
              <dd>
                {formatDrive(event.drive.minutes)} from home in {event.drive.traffic ?? "current"} traffic ({TRAVEL_PROVIDER_NAME[event.drive.provider]})
              </dd>
            </>
          )}
          {typeof calendarName === "string" && calendarName && (
            <>
              <dt>Calendar</dt>
              <dd>{calendarName}</dd>
            </>
          )}
        </dl>
        {event.description && <p class="ev-notes">{event.description}</p>}
      </article>
    </div>
  );
}
