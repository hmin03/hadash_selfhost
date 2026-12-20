import { useCallback, useEffect, useState } from "preact/hooks";
import { reflowNwsText, type WeatherAlert } from "../../../shared/weather.js";
import type { TapProps } from "./EventDetails.js";
import "./event-details.css";
import "./weather-alert-details.css";

const SEVERITY_LABEL: Record<WeatherAlert["severity"], string> = {
  extreme: "Extreme",
  severe: "Severe",
  moderate: "Moderate",
  minor: "Minor",
  unknown: "",
};

export type WeatherAlertTap = (alert: WeatherAlert) => TapProps;

/**
 * Which weather alert's details are open, by title, so the sheet follows the
 * sensor as it refreshes and goes away when the alert ends.
 */
export function useWeatherAlertDetails(alerts: WeatherAlert[]): {
  open: WeatherAlert | null;
  close: () => void;
  tap: WeatherAlertTap;
} {
  const [openTitle, setOpenTitle] = useState<string | null>(null);
  const close = useCallback(() => setOpenTitle(null), []);
  const open = openTitle === null ? null : (alerts.find((a) => a.title === openTitle) ?? null);
  return {
    open,
    close,
    /** Props that make an alert open its details when tapped. Give it the ev-tap class too. */
    tap: (alert: WeatherAlert) => ({
      role: "button" as const,
      tabIndex: 0,
      onClick: () => setOpenTitle(alert.title),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setOpenTitle(alert.title);
        }
      },
    }),
  };
}

/** "Sat, Dec 20, 6:00 PM", or "" when the time is missing or unreadable. */
export function alertTime(iso: string | null, locale?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString(locale, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/**
 * The full NWS bulletin for one weather alert: when it runs, where, what to
 * expect and what to do. Closes on a tap outside, on the close button, or
 * after two minutes so the tablet goes back to the dashboard. It is longer
 * than the event sheet's minute because there is more to read.
 */
export function WeatherAlertDetails(props: { alert: WeatherAlert; onClose: () => void }) {
  const { alert, onClose } = props;
  useEffect(() => {
    const t = setTimeout(onClose, 120_000);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [alert.title, onClose]);
  const severity = SEVERITY_LABEL[alert.severity];
  const from = alertTime(alert.onset);
  const until = alertTime(alert.ends ?? alert.expires);
  const headline = alert.headline && alert.headline.toLowerCase() !== alert.title.toLowerCase() ? alert.headline : "";
  const description = alert.description ? reflowNwsText(alert.description) : [];
  const instruction = alert.instruction ? reflowNwsText(alert.instruction) : [];
  return (
    <div class="ev-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article class={`ev-sheet wa-sheet wa-sheet--${alert.severity}`} role="dialog" aria-modal="true" aria-label={alert.title}>
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title">{alert.title}</h2>
        {headline && <p class="wa-headline">{headline}</p>}
        <dl class="ev-facts">
          {severity && (
            <>
              <dt>Severity</dt>
              <dd>
                <span class={`wa-sev wa-sev--${alert.severity}`}>{severity}</span>
                {alert.certainty && alert.certainty.toLowerCase() !== "unknown" && <span class="wa-cert"> · {alert.certainty}</span>}
              </dd>
            </>
          )}
          {from && (
            <>
              <dt>From</dt>
              <dd>{from}</dd>
            </>
          )}
          {until && (
            <>
              <dt>Until</dt>
              <dd>{until}</dd>
            </>
          )}
          {alert.areas && (
            <>
              <dt>Areas</dt>
              <dd class="wa-areas">{alert.areas}</dd>
            </>
          )}
        </dl>
        {description.length > 0 && (
          <div class="wa-text">
            {description.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}
        {instruction.length > 0 && (
          <section class="wa-do">
            <h3>What to do</h3>
            {instruction.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </section>
        )}
        {description.length === 0 && instruction.length === 0 && <p class="wa-none">No more details from the weather service.</p>}
      </article>
    </div>
  );
}
