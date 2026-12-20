import { useEffect, useState } from "preact/hooks";
import { MAX_FILTER_PATTERNS, patternError, type CalendarFilter } from "../../../shared/calendar.js";
import type { MaPlayerChoice } from "../../../shared/media.js";
import { defaultDisplay, MAX_CAMERAS, type CameraConfig, type DisplayConfig, type DisplayKind, type MaterialGradient } from "../../../shared/types.js";
import { api, type Catalog, type VikunjaProject } from "./api.js";
import { SecretInput, TestButton } from "./ConnectionsTab.js";
import { EntityPicker, EntitySelect } from "./EntityPicker.js";

const THEMES: Record<DisplayKind, string[]> = {
  kid: ["cats", "rpg", "beetle"],
  parent: ["material"],
  frame: ["frame"],
  hub: ["hub"],
  generic: ["material"],
};

const GRADIENTS: [MaterialGradient, string][] = [
  ["aurora", "Aurora (purple and pink)"],
  ["ocean", "Ocean (blue and teal)"],
  ["sunset", "Sunset (orange and rose)"],
  ["forest", "Forest (green)"],
  ["off", "Off (flat Material)"],
];

const CALENDAR_DAYS: [number, string][] = [
  [1, "Today only"],
  [2, "Today and tomorrow"],
  [3, "3 days"],
  [7, "1 week"],
  [14, "2 weeks"],
  [30, "30 days"],
];

const TASK_DAYS: [number, string][] = [
  [0, "All open tasks"],
  [1, "Due today"],
  [2, "Due by tomorrow"],
  [3, "Due within 3 days"],
  [7, "Due within 1 week"],
  [14, "Due within 2 weeks"],
  [30, "Due within 30 days"],
];

/** Music Assistant's players, listed with this display's token. */
function useMaPlayers(url: string, token: string, displayId: string, enabled: boolean) {
  const [state, setState] = useState<{ players: MaPlayerChoice[] | null; error: string }>({ players: null, error: "" });
  useEffect(() => {
    if (!enabled || !url || !token) {
      setState({ players: null, error: "" });
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .maPlayers({ url, token, displayId })
        .then((players) => live && setState({ players, error: "" }))
        .catch((e: Error) => live && setState({ players: null, error: e.message }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [url, token, displayId, enabled]);
  return state;
}

/** The Vikunja projects this display's token can see. */
function useVikunjaProjects(url: string, token: string, displayId: string, enabled: boolean) {
  const [state, setState] = useState<{ projects: VikunjaProject[] | null; error: string }>({ projects: null, error: "" });
  useEffect(() => {
    if (!enabled || !url || !token) {
      setState({ projects: null, error: "" });
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api
        .vikunjaProjects({ url, token, displayId })
        .then((projects) => live && setState({ projects, error: "" }))
        .catch((e: Error) => live && setState({ projects: null, error: e.message }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [url, token, displayId, enabled]);
  return state;
}

/** A project's title with its parents, such as "Chores / Kitchen". */
function projectPath(p: VikunjaProject, all: VikunjaProject[]): string {
  const names = [p.title];
  let parent = all.find((x) => x.id === p.parent_project_id);
  for (let i = 0; parent && i < 10; i++) {
    names.unshift(parent.title);
    parent = all.find((x) => x.id === parent!.parent_project_id);
  }
  return names.join(" / ");
}

/** A preset list plus the current value, so a hand-edited config still shows. */
function DaysSelect(props: { value: number; options: [number, string][]; unit: (n: number) => string; onChange: (n: number) => void }) {
  const options = props.options.some(([n]) => n === props.value)
    ? props.options
    : [...props.options, [props.value, props.unit(props.value)] as [number, string]].sort((a, b) => a[0] - b[0]);
  return (
    <select value={props.value} onChange={(e) => props.onChange(Number((e.target as HTMLSelectElement).value))}>
      {options.map(([n, label]) => (
        <option key={n} value={n}>{label}</option>
      ))}
    </select>
  );
}

const KIND_LABEL: Record<DisplayKind, string> = {
  kid: "Kid tablet",
  parent: "Parent tablet",
  frame: "Frame TV",
  hub: "Smart display (ThinkSmart View)",
  generic: "Other",
};

/** The title each theme shows when none is set, as the input's placeholder. */
function titlePlaceholder(d: DisplayConfig): string {
  if (d.theme === "frame") return "No title";
  if (d.theme === "beetle") return `${d.name}'s Field Journal`;
  return d.name;
}

function Field(props: { label: string; hint?: string; children: preact.ComponentChildren }) {
  return (
    <label class="field">
      <span class="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span class="muted">{props.hint}</span>}
    </label>
  );
}

function DisplayEditor(props: {
  display: DisplayConfig;
  catalog: Catalog | null;
  streams: string[] | null;
  musicAssistantUrl: string;
  vikunjaUrl: string;
  onChange: (d: DisplayConfig) => void;
  onDelete: () => void;
}) {
  const d = props.display;
  const set = (patch: Partial<DisplayConfig>) => props.onChange({ ...d, ...patch });
  const calendars = (props.catalog?.entities ?? []).filter((e) => e.domain === "calendar");
  const isTablet = d.kind !== "frame";
  // The smart display shows weather, room controls, cameras and alerts only.
  const isHub = d.kind === "hub";
  const ma = useMaPlayers(props.musicAssistantUrl, d.musicAssistantToken, d.id, isTablet && !isHub);
  const vik = useVikunjaProjects(props.vikunjaUrl, d.vikunjaToken, d.id, d.kind === "kid");

  return (
    <div class="editor">
      <div class="editor-head">
        <h2>{d.name}</h2>
        <a href={`/d/${encodeURIComponent(d.id)}`} target="_blank" rel="noreferrer">Open /d/{d.id} ↗</a>
      </div>

      <section class="card">
        <h3>General</h3>
        <div class="grid2">
          <Field label="Name">
            <input value={d.name} onInput={(e) => set({ name: (e.target as HTMLInputElement).value })} />
          </Field>
          <Field label="Dashboard title" hint={`Shown at the top of the dashboard. Leave blank for the default${d.theme === "frame" ? " (no title)" : ""}.`}>
            <input
              value={d.title}
              maxLength={60}
              placeholder={titlePlaceholder(d)}
              onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
            />
          </Field>
          <Field label="Type">
            <select
              value={d.kind}
              onChange={(e) => {
                const kind = (e.target as HTMLSelectElement).value as DisplayKind;
                // Switch to the new type's theme when the current one isn't offered for it.
                set({ kind, theme: THEMES[kind].includes(d.theme) ? d.theme : THEMES[kind][0]! });
              }}
            >
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </Field>
          <Field label="Theme">
            <select value={d.theme} onChange={(e) => set({ theme: (e.target as HTMLSelectElement).value })}>
              {[...new Set([d.theme, ...THEMES[d.kind]])].map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Light / dark" hint="Every theme has both. Auto goes dark at sunset and light at sunrise, from sun.sun.">
            <div class="inline">
              <select
                value={d.themeSchedule.mode}
                onChange={(e) => set({ themeSchedule: { ...d.themeSchedule, mode: (e.target as HTMLSelectElement).value as DisplayConfig["themeSchedule"]["mode"] } })}
              >
                <option value="auto">Auto (sun)</option>
                <option value="light">Always light</option>
                <option value="dark">Always dark</option>
              </select>
              {d.themeSchedule.mode === "auto" && (
                <input
                  type="number"
                  class="narrow"
                  value={d.themeSchedule.offsetMin}
                  title="Offset in minutes. Negative switches earlier."
                  onInput={(e) => set({ themeSchedule: { ...d.themeSchedule, offsetMin: Number((e.target as HTMLInputElement).value) || 0 } })}
                />
              )}
              {d.themeSchedule.mode === "auto" && <span class="muted">min offset</span>}
            </div>
          </Field>
          {d.theme === "material" && (
            <Field label="Gradient" hint="Colors for the background, clock and lit tiles, in light and dark.">
              <select value={d.gradient} onChange={(e) => set({ gradient: (e.target as HTMLSelectElement).value as MaterialGradient })}>
                {GRADIENTS.map(([g, label]) => (
                  <option key={g} value={g}>{label}</option>
                ))}
              </select>
            </Field>
          )}
        </div>
      </section>

      <section class="card">
        <h3>Weather</h3>
        <div class="grid2">
          <Field label="Weather entity">
            <EntitySelect catalog={props.catalog} domains={["weather"]} value={d.weatherEntity} onChange={(weatherEntity) => set({ weatherEntity })} placeholder="weather.home" />
          </Field>
          <Field label="Weather alerts sensor" hint="For example the NWS alerts sensor.">
            <EntitySelect catalog={props.catalog} domains={["sensor"]} value={d.weatherAlertsEntity} onChange={(weatherAlertsEntity) => set({ weatherAlertsEntity })} placeholder="sensor.nws_alerts" />
          </Field>
        </div>
      </section>

      {!isHub && (
      <section class="card">
        <h3>Calendars</h3>
        {calendars.length === 0 ? (
          <p class="muted">{props.catalog ? "No calendar entities found in Home Assistant." : "Connect Home Assistant to choose calendars."}</p>
        ) : (
          <div class="checks">
            {calendars.map((cal) => (
              <label key={cal.entity_id} class="check">
                <input
                  type="checkbox"
                  checked={d.calendars.includes(cal.entity_id)}
                  onChange={(e) =>
                    set({
                      calendars: (e.target as HTMLInputElement).checked
                        ? [...d.calendars, cal.entity_id]
                        : d.calendars.filter((x) => x !== cal.entity_id),
                    })
                  }
                />
                {cal.name}
              </label>
            ))}
          </div>
        )}
        {calendars.some((cal) => d.calendars.includes(cal.entity_id)) && (
          <div class="cal-filters">
            <div class="field-label">Event filters</div>
            <p class="muted">
              One pattern per line, matched against event titles and ignoring case. A plain word or phrase matches anywhere in
              the title; write <code>/pattern/</code> for a regular expression, such as <code>/^(soccer|swim)\b/</code>. With
              any Show only patterns, only matching events appear. Hide patterns always win.
            </p>
            {calendars
              .filter((cal) => d.calendars.includes(cal.entity_id))
              .map((cal) => (
                <CalendarFilterEditor
                  key={cal.entity_id}
                  name={cal.name}
                  filter={d.calendarFilters[cal.entity_id] ?? { allow: [], block: [] }}
                  onChange={(f) => set({ calendarFilters: { ...d.calendarFilters, [cal.entity_id]: f } })}
                />
              ))}
          </div>
        )}
        <Field
          label="Look ahead"
          hint={d.kind === "frame" ? "The TV lists up to 4 events: today's first, then the next days." : "Days with no events are skipped after today."}
        >
          <DaysSelect value={d.calendarDays} options={CALENDAR_DAYS} unit={(n) => `${n} days`} onChange={(calendarDays) => set({ calendarDays })} />
        </Field>
        <label class="check">
          <input
            type="checkbox"
            checked={d.showEventLocation}
            onChange={(e) => set({ showEventLocation: (e.target as HTMLInputElement).checked })}
          />
          Show event locations, when the calendar has one
        </label>
        {isTablet && <p class="muted">Tap an event on the tablet to see its time, location and notes.</p>}
      </section>
      )}

      {d.kind === "kid" && (
        <section class="card">
          <h3>Tasks (Vikunja)</h3>
          <Field
            label="This display's API token"
            hint="Create a token for this tablet in Vikunja under Settings → API Tokens, with the permissions listed in the README. The token stays on the server."
          >
            <SecretInput value={d.vikunjaToken} placeholder="Vikunja API token" onChange={(vikunjaToken) => set({ vikunjaToken })} />
          </Field>
          {props.vikunjaUrl ? (
            d.vikunjaToken && <TestButton service="vikunja" body={{ url: props.vikunjaUrl, token: d.vikunjaToken, displayId: d.id }} />
          ) : (
            <p class="muted">Add the Vikunja URL under Connections first.</p>
          )}
          {vik.error && <p class="muted bad">Vikunja: {vik.error}</p>}
          {vik.projects ? (
            <div class="field">
              <span class="field-label">Task lists</span>
              {vik.projects.length === 0 && <p class="muted">This token can't see any projects.</p>}
              <div class="checks">
                {vik.projects.map((p) => (
                  <label key={p.id} class="check">
                    <input
                      type="checkbox"
                      checked={d.vikunjaProjectIds.includes(p.id)}
                      onChange={(e) =>
                        set({
                          vikunjaProjectIds: (e.target as HTMLInputElement).checked
                            ? [...d.vikunjaProjectIds, p.id]
                            : d.vikunjaProjectIds.filter((id) => id !== p.id),
                        })
                      }
                    />
                    {projectPath(p, vik.projects!)}
                  </label>
                ))}
                {d.vikunjaProjectIds
                  .filter((id) => !vik.projects!.some((p) => p.id === id))
                  .map((id) => (
                    <label key={id} class="check">
                      <input type="checkbox" checked onChange={() => set({ vikunjaProjectIds: d.vikunjaProjectIds.filter((x) => x !== id) })} />
                      Project {id} (not visible to this token)
                    </label>
                  ))}
              </div>
              <span class="muted">Tasks from every ticked project show together on the dashboard.</span>
            </div>
          ) : (
            !vik.error && props.vikunjaUrl && <p class="muted">{d.vikunjaToken ? "Loading projects…" : "Add this display's token to choose a project."}</p>
          )}
          {d.vikunjaProjectIds.length > 0 && (
            <>
              <Field label="Look ahead" hint="By due date. Overdue tasks always show, and so do tasks finished today.">
                <DaysSelect value={d.taskDays} options={TASK_DAYS} unit={(n) => `Due within ${n} days`} onChange={(taskDays) => set({ taskDays })} />
              </Field>
              {d.taskDays > 0 && (
                <label class="check">
                  <input
                    type="checkbox"
                    checked={d.showUndatedTasks}
                    onChange={(e) => set({ showUndatedTasks: (e.target as HTMLInputElement).checked })}
                  />
                  Also show tasks with no due date
                </label>
              )}
            </>
          )}
        </section>
      )}

      {isTablet && (
        <section class="card">
          <h3>Room controls</h3>
          <Field label="Home Assistant area" hint="Entities in this area are suggested below.">
            <select value={d.areaId} onChange={(e) => set({ areaId: (e.target as HTMLSelectElement).value })}>
              <option value="">None</option>
              {(props.catalog?.areas ?? []).map((a) => (
                <option key={a.area_id} value={a.area_id}>{a.name}</option>
              ))}
              {d.areaId && !props.catalog?.areas.some((a) => a.area_id === d.areaId) && <option value={d.areaId}>{d.areaId}</option>}
            </select>
          </Field>
          <p class="muted">Type a display name next to a control to rename it on this dashboard. Leave it blank to use the Home Assistant name. Tick "Garage door" on a cover, such as a ratgdo, to open garage door controls when it's tapped.{!isHub && " Media players come from Music Assistant: set this display's token under Music Assistant below, then add its players here."}</p>
          {ma.error && <p class="muted bad">Music Assistant: {ma.error}</p>}
          <EntityPicker
            catalog={props.catalog}
            areaId={d.areaId}
            value={d.entities}
            onChange={(entities) => set({ entities })}
            names={d.entityNames}
            onNamesChange={(entityNames) => set({ entityNames })}
            garageDoors={d.garageDoors}
            onGarageDoorsChange={(garageDoors) => set({ garageDoors })}
            maPlayers={isHub ? null : ma.players}
          />
        </section>
      )}

      {isHub && <CamerasEditor cameras={d.cameras} streams={props.streams} onChange={(cameras) => set({ cameras })} />}

      {isTablet && !isHub && (
        <section class="card">
          <h3>Music Assistant</h3>
          <Field
            label="This display's access token"
            hint="Create a long-lived token for this tablet in your Music Assistant user profile. It lets this display's media player controls browse, search and play. The token stays on the server."
          >
            <SecretInput value={d.musicAssistantToken} placeholder="Music Assistant long-lived access token" onChange={(musicAssistantToken) => set({ musicAssistantToken })} />
          </Field>
          {props.musicAssistantUrl ? (
            d.musicAssistantToken && <TestButton service="musicassistant" body={{ url: props.musicAssistantUrl, token: d.musicAssistantToken, displayId: d.id }} />
          ) : (
            <p class="muted">Add the Music Assistant URL under Connections first.</p>
          )}
        </section>
      )}

      {d.kind !== "kid" && (
        <section class="card">
          <h3>Doorbell camera</h3>
          <label class="check">
            <input type="checkbox" checked={d.doorbell.enabled} onChange={(e) => set({ doorbell: { ...d.doorbell, enabled: (e.target as HTMLInputElement).checked } })} />
            Pop up the camera when a person is detected
          </label>
          {d.kind === "frame" && (
            <label class="check">
              <input type="checkbox" checked={d.doorbell.persistent} onChange={(e) => set({ doorbell: { ...d.doorbell, persistent: (e.target as HTMLInputElement).checked } })} />
              Always show a small live view in the corner
            </label>
          )}
          {(d.doorbell.enabled || d.doorbell.persistent) && (
            <div class="grid2">
              <Field
                label="go2rtc stream"
                hint={d.kind === "frame" && d.doorbell.format === "mse" ? "For an always-on H.264 view, Frigate's low-resolution substream is easier on the Pi." : undefined}
              >
                {props.streams ? (
                  <select value={d.doorbell.stream} onChange={(e) => set({ doorbell: { ...d.doorbell, stream: (e.target as HTMLSelectElement).value } })}>
                    <option value="">Choose…</option>
                    {[...new Set([...(d.doorbell.stream ? [d.doorbell.stream] : []), ...props.streams])].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                ) : (
                  <input value={d.doorbell.stream} placeholder="doorbell" onInput={(e) => set({ doorbell: { ...d.doorbell, stream: (e.target as HTMLInputElement).value } })} />
                )}
              </Field>
              <Field label="Stream format" hint="MJPEG for MJPEG cameras (no video decoding on the device). MSE for H.264/H.265 streams.">
                <select
                  value={d.doorbell.format}
                  onChange={(e) => set({ doorbell: { ...d.doorbell, format: (e.target as HTMLSelectElement).value as "mjpeg" | "mse" } })}
                >
                  <option value="mjpeg">MJPEG</option>
                  <option value="mse">MSE (H.264 / H.265)</option>
                </select>
              </Field>
              <Field
                label="Person detected entity"
                hint={
                  d.doorbell.enabled
                    ? "Frigate's occupancy sensor, e.g. binary_sensor.doorbell_person_occupancy"
                    : "Optional. Highlights the live view while someone is at the door."
                }
              >
                <EntitySelect catalog={props.catalog} domains={["binary_sensor"]} value={d.doorbell.personEntity} onChange={(personEntity) => set({ doorbell: { ...d.doorbell, personEntity } })} />
              </Field>
              {d.doorbell.enabled && (
                <Field label="Close after (seconds)">
                  <input type="number" min={5} max={600} value={d.doorbell.timeoutSec} onInput={(e) => set({ doorbell: { ...d.doorbell, timeoutSec: Number((e.target as HTMLInputElement).value) || 30 } })} />
                </Field>
              )}
            </div>
          )}
        </section>
      )}

      <div class="danger">
        <button type="button" class="btn-danger" onClick={() => confirm(`Delete ${d.name}?`) && props.onDelete()}>
          Delete display
        </button>
      </div>
    </div>
  );
}

export function DisplaysTab(props: {
  displays: DisplayConfig[];
  catalog: Catalog | null;
  streams: string[] | null;
  musicAssistantUrl: string;
  vikunjaUrl: string;
  onChange: (d: DisplayConfig[]) => void;
}) {
  const [selected, setSelected] = useState(props.displays[0]?.id ?? "");
  const current = props.displays.find((d) => d.id === selected) ?? props.displays[0];

  const add = () => {
    const id = prompt("Display id (letters, numbers, - and _; used in the URL /d/<id>)")?.trim();
    if (!id) return;
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return alert("Use only letters, numbers, - and _.");
    if (props.displays.some((d) => d.id === id)) return alert("That id is already used.");
    props.onChange([...props.displays, defaultDisplay(id, id, "generic", "material")]);
    setSelected(id);
  };

  return (
    <div class="split">
      <nav class="sidebar">
        {props.displays.map((d) => (
          <button type="button" key={d.id} class={d.id === current?.id ? "active" : ""} onClick={() => setSelected(d.id)}>
            <span>{d.name}</span>
            <span class="muted">{KIND_LABEL[d.kind]}</span>
          </button>
        ))}
        <button type="button" class="add" onClick={add}>+ Add display</button>
      </nav>
      {current ? (
        <DisplayEditor
          key={current.id}
          display={current}
          catalog={props.catalog}
          streams={props.streams}
          musicAssistantUrl={props.musicAssistantUrl}
          vikunjaUrl={props.vikunjaUrl}
          onChange={(nd) => props.onChange(props.displays.map((d) => (d.id === nd.id ? nd : d)))}
          onDelete={() => props.onChange(props.displays.filter((d) => d.id !== current.id))}
        />
      ) : (
        <p class="muted">No displays yet.</p>
      )}
    </div>
  );
}

/** The hub's camera grid: go2rtc streams in order, each with a label and a live-view format. */
function CamerasEditor(props: { cameras: CameraConfig[]; streams: string[] | null; onChange: (c: CameraConfig[]) => void }) {
  const { cameras } = props;
  const update = (i: number, patch: Partial<CameraConfig>) => props.onChange(cameras.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const move = (i: number, d: number) => {
    const next = [...cameras];
    const [c] = next.splice(i, 1);
    next.splice(i + d, 0, c!);
    props.onChange(next);
  };
  const unused = (props.streams ?? []).filter((s) => !cameras.some((c) => c.stream === s));
  const [custom, setCustom] = useState("");
  const add = (stream: string) => {
    const s = stream.trim();
    if (!s || cameras.some((c) => c.stream === s) || cameras.length >= MAX_CAMERAS) return;
    props.onChange([...cameras, { stream: s, name: "", format: "mjpeg" }]);
  };
  return (
    <section class="card">
      <h3>Cameras</h3>
      <p class="muted">
        go2rtc streams shown on the dashboard, up to {MAX_CAMERAS}. Each tile shows a snapshot that refreshes every 10 seconds;
        tap it on the display to watch that camera live, full screen. Frigate's low-resolution substreams load fastest.
      </p>
      {cameras.length > 0 && (
        <table class="cam-table">
          <thead>
            <tr>
              <th>Stream</th>
              <th>Label</th>
              <th>Live view</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cameras.map((c, i) => (
              <tr key={c.stream}>
                <td><code>{c.stream}</code></td>
                <td>
                  <input value={c.name} maxLength={60} placeholder={c.stream} onInput={(e) => update(i, { name: (e.target as HTMLInputElement).value })} />
                </td>
                <td>
                  <select value={c.format} onChange={(e) => update(i, { format: (e.target as HTMLSelectElement).value as CameraConfig["format"] })}>
                    <option value="mjpeg">MJPEG</option>
                    <option value="mse">MSE (H.264 / H.265)</option>
                  </select>
                </td>
                <td class="cam-actions">
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                  <button type="button" disabled={i === cameras.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                  <button type="button" onClick={() => props.onChange(cameras.filter((_, j) => j !== i))}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {cameras.length < MAX_CAMERAS &&
        (props.streams ? (
          unused.length > 0 ? (
            <Field label="Add a camera">
              <select value="" onChange={(e) => add((e.target as HTMLSelectElement).value)}>
                <option value="">Choose a stream…</option>
                {unused.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          ) : (
            <p class="muted">Every go2rtc stream is already on this display.</p>
          )
        ) : (
          <Field label="Add a camera" hint="Add the go2rtc URL under Connections to pick from its streams.">
            <div class="inline">
              <input value={custom} placeholder="front_door" onInput={(e) => setCustom((e.target as HTMLInputElement).value)} />
              <button
                type="button"
                onClick={() => {
                  add(custom);
                  setCustom("");
                }}
              >
                Add
              </button>
            </div>
          </Field>
        ))}
    </section>
  );
}

/** Lines that are kept as typed, blanks included, so Enter adds a line while editing. Saving drops the blanks. */
function PatternList(props: { label: string; hint: string; lines: string[]; onChange: (lines: string[]) => void }) {
  const errors = props.lines
    .map((line, i) => ({ line: i + 1, error: line.trim() ? patternError(line) : "" }))
    .filter((e) => e.error);
  const count = props.lines.filter((l) => l.trim()).length;
  return (
    <label>
      <span class="field-label">{props.label}</span>
      <textarea
        rows={3}
        value={props.lines.join("\n")}
        placeholder={props.hint}
        spellcheck={false}
        onInput={(e) => {
          const v = (e.target as HTMLTextAreaElement).value;
          props.onChange(v === "" ? [] : v.split("\n"));
        }}
      />
      {errors.map((e) => (
        <span key={e.line} class="muted bad">Line {e.line}: {e.error}. It is ignored.</span>
      ))}
      {count > MAX_FILTER_PATTERNS && <span class="muted bad">Only the first {MAX_FILTER_PATTERNS} patterns are kept.</span>}
    </label>
  );
}

function filterSummary(f: CalendarFilter): string {
  const n = (lines: string[]) => lines.filter((l) => l.trim() && !patternError(l)).length;
  const allow = n(f.allow);
  const block = n(f.block);
  if (!allow && !block) return "All events";
  return [allow && `${allow} show only`, block && `${block} hide`].filter(Boolean).join(" · ");
}

function CalendarFilterEditor(props: { name: string; filter: CalendarFilter; onChange: (f: CalendarFilter) => void }) {
  const f = props.filter;
  // Starts open when the calendar already has patterns.
  const [open, setOpen] = useState(() => f.allow.some((l) => l.trim()) || f.block.some((l) => l.trim()));
  return (
    <details class="cal-filter" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>
        <strong>{props.name}</strong> <span class="muted">· {filterSummary(f)}</span>
      </summary>
      <div class="grid2">
        <PatternList
          label="Show only events matching"
          hint={"Leave empty to show every event\nsoccer\n/^(swim|piano) lesson/"}
          lines={f.allow}
          onChange={(allow) => props.onChange({ ...f, allow })}
        />
        <PatternList
          label="Hide events matching"
          hint={"cancelled\n/^(busy|private)$/"}
          lines={f.block}
          onChange={(block) => props.onChange({ ...f, block })}
        />
      </div>
    </details>
  );
}
