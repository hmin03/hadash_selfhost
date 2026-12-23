import { useMemo, useState } from "preact/hooks";
import type { MaPlayerChoice } from "../../../shared/media.js";
import type { Catalog, CatalogEntity } from "./api.js";

const label = (e: CatalogEntity | undefined, id: string) => (e ? `${e.name} (${id})` : id);

/** Single entity chooser backed by the HA catalog, with free text as a fallback. */
export function EntitySelect(props: {
  catalog: Catalog | null;
  value: string;
  onChange: (v: string) => void;
  domains?: string[];
  placeholder?: string;
}) {
  const listId = useMemo(() => `ents-${Math.random().toString(36).slice(2)}`, []);
  const options = (props.catalog?.entities ?? []).filter(
    (e) => !props.domains || props.domains.includes(e.domain),
  );
  return (
    <>
      <input
        type="text"
        list={listId}
        value={props.value}
        placeholder={props.placeholder ?? "entity_id"}
        onInput={(e) => props.onChange((e.target as HTMLInputElement).value.trim())}
      />
      <datalist id={listId}>
        {options.map((e) => (
          <option key={e.entity_id} value={e.entity_id}>
            {e.name}
          </option>
        ))}
      </datalist>
    </>
  );
}

/** Domains that make sense as room controls on a tablet. */
export const CONTROL_DOMAINS = [
  "light",
  "switch",
  "fan",
  "climate",
  "cover",
  "lock",
  "scene",
  "script",
  "input_boolean",
  "sensor",
  "binary_sensor",
  "vacuum",
  "button",
];

/** Values every entity can show that aren't in its attributes. */
const BUILT_IN_VALUES = ["state", "last_changed"];

/**
 * Ordered multi-select of entities. Suggests the display's area first and
 * lets you search everything else.
 */
export function EntityPicker(props: {
  catalog: Catalog | null;
  areaId: string;
  value: string[];
  onChange: (v: string[]) => void;
  /** Display names keyed by entity id. Blank uses the Home Assistant name. */
  names: Record<string, string>;
  onNamesChange: (v: Record<string, string>) => void;
  /** Optional HA attribute name to show instead of default state, keyed by entity id. */
  attributes: Record<string, string>;
  onAttributesChange: (v: Record<string, string>) => void;
  /** Covers marked as garage doors. */
  garageDoors: string[];
  onGarageDoorsChange: (v: string[]) => void;
  /** Music Assistant's players, or null when Music Assistant isn't set up for this display. */
  maPlayers: MaPlayerChoice[] | null;
}) {
  const [query, setQuery] = useState("");
  const attrListPrefix = useMemo(() => `attrs-${Math.random().toString(36).slice(2)}`, []);
  // Media players come from Music Assistant, not Home Assistant's media_player entities.
  const haEntities = useMemo(() => (props.catalog?.entities ?? []).filter((e) => e.domain !== "media_player"), [props.catalog]);
  const maEntities: CatalogEntity[] = useMemo(
    () => (props.maPlayers ?? []).map((p) => ({ entity_id: p.id, name: p.name, domain: "music_assistant", area_id: null, attributes: [] })),
    [props.maPlayers],
  );
  const byId = useMemo(() => new Map([...haEntities, ...maEntities].map((e) => [e.entity_id, e])), [haEntities, maEntities]);
  const selected = new Set(props.value);
  const missing = (id: string) => (id.startsWith("ma:") ? props.maPlayers !== null && !byId.has(id) : haEntities.length > 0 && !byId.has(id));

  const suggestions = haEntities.filter(
    (e) => props.areaId && e.area_id === props.areaId && CONTROL_DOMAINS.includes(e.domain) && !selected.has(e.entity_id),
  );
  const maSuggestions = maEntities.filter((e) => !selected.has(e.entity_id));

  const q = query.trim().toLowerCase();
  const results = q
    ? [...maEntities, ...haEntities]
        .filter(
          (e) =>
            !selected.has(e.entity_id) &&
            (e.entity_id.toLowerCase().includes(q) || e.name.toLowerCase().includes(q)),
        )
        .slice(0, 30)
    : [];

  const move = (i: number, d: -1 | 1) => {
    const next = [...props.value];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    props.onChange(next);
  };

  return (
    <div class="picker">
      {props.value.length === 0 ? (
        <p class="muted">No entities yet.</p>
      ) : (
        <ol class="picker-selected">
          {props.value.map((id, i) => (
            <li key={id}>
              <span class="picker-num">{i + 1}.</span>
              <span class="picker-entity">
                <span class={missing(id) ? "missing" : ""} title={missing(id) ? (id.startsWith("ma:") ? "Not found in Music Assistant" : "Not found in Home Assistant") : ""}>
                  {id.startsWith("ma:") ? `${byId.get(id)?.name ?? id.slice(3)} (Music Assistant)` : label(byId.get(id), id)}
                </span>
                <input
                  type="text"
                  class="picker-alias"
                  maxLength={60}
                  value={props.names[id] ?? ""}
                  placeholder={byId.get(id)?.name ?? "Display name"}
                  aria-label={`Display name for ${id}`}
                  title="Name shown on the dashboard. Leave blank to use the Home Assistant name."
                  onInput={(e) => {
                    const next = { ...props.names };
                    const v = (e.target as HTMLInputElement).value;
                    if (v.trim()) next[id] = v;
                    else delete next[id];
                    props.onNamesChange(next);
                  }}
                />
                {!id.startsWith("ma:") && (
                  <>
                    <input
                      type="text"
                      class="picker-attr"
                      list={`${attrListPrefix}-${i}`}
                      maxLength={80}
                      value={props.attributes[id] ?? ""}
                      placeholder="Attribute (default state)"
                      aria-label={`Attribute to display for ${id}`}
                      title="Optional Home Assistant attribute (or 'state' or 'last_changed') to display on the tile instead of its default state."
                      onInput={(e) => {
                        const next = { ...props.attributes };
                        const v = (e.target as HTMLInputElement).value;
                        if (v.trim()) next[id] = v;
                        else delete next[id];
                        props.onAttributesChange(next);
                      }}
                    />
                    <datalist id={`${attrListPrefix}-${i}`}>
                      {[...BUILT_IN_VALUES, ...(byId.get(id)?.attributes ?? []).filter((attr) => !BUILT_IN_VALUES.includes(attr))].map((attr) => (
                        <option key={attr} value={attr} />
                      ))}
                    </datalist>
                  </>
                )}
                {id.startsWith("cover.") && (
                  <label class="check picker-garage" title="Tapping it opens garage door controls (open, stop, close, light, remote lockout) laid out for a ratgdo.">
                    <input
                      type="checkbox"
                      checked={props.garageDoors.includes(id)}
                      onChange={(e) => {
                        const on = (e.target as HTMLInputElement).checked;
                        props.onGarageDoorsChange(on ? [...props.garageDoors, id] : props.garageDoors.filter((x) => x !== id));
                      }}
                    />
                    Garage door
                  </label>
                )}
              </span>
              <span class="row-actions">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === props.value.length - 1} aria-label="Move down">↓</button>
                <button type="button" onClick={() => props.onChange(props.value.filter((x) => x !== id))} aria-label="Remove">✕</button>
              </span>
            </li>
          ))}
        </ol>
      )}

      {suggestions.length > 0 && (
        <div class="picker-suggest">
          <div class="picker-suggest-head">
            <strong>In this area</strong>
            <button type="button" onClick={() => props.onChange([...props.value, ...suggestions.map((e) => e.entity_id)])}>
              Add all ({suggestions.length})
            </button>
          </div>
          <div class="chips">
            {suggestions.map((e) => (
              <button type="button" class="chip" key={e.entity_id} onClick={() => props.onChange([...props.value, e.entity_id])}>
                + {e.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {maSuggestions.length > 0 && (
        <div class="picker-suggest">
          <div class="picker-suggest-head">
            <strong>Music Assistant players</strong>
          </div>
          <div class="chips">
            {maSuggestions.map((e) => (
              <button type="button" class="chip" key={e.entity_id} onClick={() => props.onChange([...props.value, e.entity_id])}>
                + {e.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <input
        type="search"
        placeholder={props.catalog ? "Search all entities…" : "Connect Home Assistant to search entities"}
        value={query}
        disabled={!props.catalog}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
      />
      {results.length > 0 && (
        <ul class="picker-results">
          {results.map((e) => (
            <li key={e.entity_id}>
              <button
                type="button"
                onClick={() => {
                  props.onChange([...props.value, e.entity_id]);
                  setQuery("");
                }}
              >
                {e.name} <span class="muted">{e.domain === "music_assistant" ? "Music Assistant player" : e.entity_id}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
