import { render } from "preact";
import { useEffect, useMemo } from "preact/hooks";
import { evaluateAlerts, sortAlerts } from "../../../shared/alerts.js";
import { isDark } from "../../../shared/sun.js";
import { dashboardTitle } from "../../../shared/types.js";
import { displayIdFromPath } from "../lib/ha.js";
import { BeetleDashboard } from "../themes/beetle/BeetleDashboard.js";
import { CatsDashboard } from "../themes/cats/CatsDashboard.js";
import { FrameDashboard } from "../themes/frame/FrameDashboard.js";
import { MaterialDashboard } from "../themes/material/MaterialDashboard.js";
import { RpgDashboard } from "../themes/rpg/RpgDashboard.js";
import { DoorbellOverlay, useDoorbell } from "./Doorbell.js";
import type { ThemeProps } from "./theme.js";
import { useMaPlayers } from "./media.js";
import { AlertBanner } from "./AlertBanner.js";
import { AlertSoundControls, useAlertSounds } from "./AlertSounds.js";
import { useDisplayConfig, useHa, useNow, useUptimeAlerts } from "./data.js";
import "./display.css";

/**
 * Loads the display's config, keeps one live HA connection, evaluates alert
 * rules, and hands everything to the display's theme. Themes not built yet
 * fall back to a simple clock-and-status shell.
 */
const THEMES: Record<string, (p: ThemeProps) => preact.JSX.Element> = {
  cats: CatsDashboard,
  rpg: RpgDashboard,
  beetle: BeetleDashboard,
  material: MaterialDashboard,
  frame: FrameDashboard,
};

function Display({ id }: { id: string }) {
  const { config, error } = useDisplayConfig(id);
  const ha = useHa(id);
  const now = useNow();
  const dark = config ? isDark(config.display.themeSchedule, ha.entities["sun.sun"], now) : false;

  // Lets shared overlays (doorbell, event details) match the dashboard.
  useEffect(() => {
    document.documentElement.dataset.mode = dark ? "dark" : "light";
  }, [dark]);

  const uptimeAlerts = useUptimeAlerts(id, config?.alertRules);
  const alerts = useMemo(
    () => (config ? sortAlerts([...evaluateAlerts(config.alertRules, id, ha.entities), ...uptimeAlerts]) : []),
    [config, ha.entities, id, uptimeAlerts],
  );

  const wantsSound = useMemo(
    () => !!config?.alertRules.some((r) => r.enabled && r.sound !== "none" && r.displays.includes(id)),
    [config, id],
  );
  const sounds = useAlertSounds(alerts, wantsSound);
  const soundControls = <AlertSoundControls blocked={sounds.blocked} ringing={sounds.ringing} onSilence={sounds.silence} />;

  const doorbell = useDoorbell(config?.display, ha.entities);
  const maPlayers = useMaPlayers(id, config?.display.entities ?? []);

  // Name the browser tab after the admin-set title, when there is one.
  const customTitle = config?.display.title;
  useEffect(() => {
    document.title = customTitle ? `${customTitle} · HADash` : `HADash · ${id}`;
  }, [customTitle, id]);

  if (config) {
    const Theme = THEMES[config.display.theme];
    if (Theme) {
      return (
        <>
          <Theme id={id} config={config} conn={ha.conn} entities={ha.entities} maPlayers={maPlayers} status={ha.status} epoch={ha.epoch} alerts={alerts} dark={dark} />
          {doorbell.open && <DoorbellOverlay displayId={id} format={config.display.doorbell.format} onClose={doorbell.dismiss} />}
          {soundControls}
        </>
      );
    }
  }

  const { status } = ha;
  return (
    <div class={`hd-root hd-kind--${config?.display.kind ?? "generic"}`}>
      <AlertBanner alerts={alerts} />
      {soundControls}
      <main class="hd-shell">
        <div class="hd-clock">{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</div>
        <div class="hd-date">{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        <h1>{config ? dashboardTitle(config.display, config.display.name) : id}</h1>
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
