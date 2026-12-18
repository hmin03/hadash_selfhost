import { subscribeEntities, type HassEntities } from "home-assistant-js-websocket";
import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { evaluateAlerts } from "../../../shared/alerts.js";
import type { PublicDisplayConfig } from "../../../shared/types.js";
import { connectDisplay, displayIdFromPath, type ConnectionStatus } from "../lib/ha.js";
import { AlertBanner } from "./AlertBanner.js";
import "./display.css";

/**
 * Step 1 shell for every display: loads the display's config, keeps a live
 * HA connection through the proxy and shows the alert banner. The themed
 * widgets for each display are built on top of this in later steps.
 */
function Display({ id }: { id: string }) {
  const [config, setConfig] = useState<PublicDisplayConfig | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<ConnectionStatus>({ state: "connecting" });
  const [entities, setEntities] = useState<HassEntities>({});
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetch(`/api/displays/${encodeURIComponent(id)}`)
        .then((r) => {
          if (r.status === 404) throw new Error(`No display named "${id}". Add it in /admin.`);
          if (!r.ok) throw new Error(`Server returned ${r.status}`);
          return r.json() as Promise<PublicDisplayConfig>;
        })
        .then((c) => {
          if (!cancelled) {
            setConfig(c);
            setError("");
          }
        })
        .catch((e: Error) => !cancelled && setError(e.message));
    load();
    // Pick up admin changes without touching the tablet.
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [id]);

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let closed = false;
    connectDisplay(id, setStatus).then((conn) => {
      if (closed) return conn.close();
      unsub = subscribeEntities(conn, setEntities);
    });
    return () => {
      closed = true;
      unsub?.();
    };
  }, [id]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const alerts = useMemo(
    () => (config ? evaluateAlerts(config.alertRules, id, entities) : []),
    [config, entities, id],
  );

  return (
    <div class={`hd-root hd-kind--${config?.display.kind ?? "generic"}`}>
      <AlertBanner alerts={alerts} />
      <main class="hd-shell">
        <div class="hd-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="hd-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        <h1>{config?.display.name ?? id}</h1>
        {error && <p class="hd-error">{error}</p>}
        <p class={`hd-status hd-status--${status.state}`}>
          {status.state === "connected"
            ? `Connected to Home Assistant ${status.haVersion}`
            : status.state === "connecting"
              ? "Connecting to Home Assistant…"
              : `Home Assistant: ${status.message}`}
        </p>
        <p class="hd-note">Theme “{config?.display.theme ?? "…"}” arrives in a later step.</p>
      </main>
    </div>
  );
}

const id = displayIdFromPath();
document.title = `HADash · ${id}`;
render(<Display id={id} />, document.getElementById("app")!);
