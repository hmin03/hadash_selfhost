import type { ActiveAlert } from "../../../shared/alerts.js";

/** Smart home alerts, most severe first. Hidden when nothing is active. */
export function AlertBanner({ alerts }: { alerts: ActiveAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <div class="hd-alerts" role="alert">
      {alerts.map((a) => (
        <div key={a.ruleId} class={`hd-alert hd-alert--${a.severity}`}>
          {a.message}
        </div>
      ))}
    </div>
  );
}
