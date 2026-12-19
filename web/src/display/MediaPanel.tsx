import type { Connection, HassEntities } from "home-assistant-js-websocket";
import { useEffect, useState } from "preact/hooks";
import { formatDuration, isMaPlayerId, type MaPlayerState, type MediaItem, type MediaKind, type SearchResults } from "../../../shared/media.js";
import {
  artUrl,
  livePosition,
  nextRepeat,
  playerControls,
  playerFor,
  useLibrary,
  useQueue,
  useSearch,
  type Enqueue,
  type Player,
  type PlayerControls,
} from "./media.js";
import "./media.css";

/** The sheet closes itself after this long without a touch. */
const IDLE_CLOSE_MS = 120_000;

type Tab = "queue" | "playlist" | "album" | "artist" | "radio" | "search";

const TABS: { id: Tab; label: string }[] = [
  { id: "queue", label: "Up next" },
  { id: "playlist", label: "Playlists" },
  { id: "album", label: "Albums" },
  { id: "artist", label: "Artists" },
  { id: "radio", label: "Radio" },
  { id: "search", label: "Search" },
];

const run = (p: Promise<unknown> | undefined) => void p?.catch(() => {});

/**
 * A media player: cover art, playback and volume controls, and for Music
 * Assistant players the queue, library (playlists, albums, artists, radio)
 * and search, with tap to play and + to add to the queue. Music Assistant
 * players are read and driven straight through Music Assistant; a Home
 * Assistant media_player gets the playback controls only.
 */
export function MediaPanel(props: {
  displayId: string;
  entityId: string;
  name: string;
  entities: HassEntities;
  maPlayers: Record<string, MaPlayerState>;
  conn: Connection | null;
  onClose: () => void;
}) {
  const { conn, onClose, displayId, entityId } = props;
  const isMa = isMaPlayerId(entityId);
  const p = playerFor(entityId, props.entities, props.maPlayers);
  const ctl = playerControls(displayId, conn, p, isMa);
  const canAct = (isMa || !!conn) && !p.unavailable;
  const [poke, setPoke] = useState(0);
  const [tab, setTab] = useState<Tab>("queue");

  useEffect(() => {
    const timer = setTimeout(onClose, IDLE_CLOSE_MS);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose, poke]);

  return (
    <div class="ev-backdrop mp-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <article
        class={`ev-sheet mp-sheet ${isMa ? "mp-sheet--ma" : ""} ${p.playing ? "is-playing" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${props.name} media player`}
        onPointerDown={() => setPoke((n) => n + 1)}
        onKeyDown={() => setPoke((n) => n + 1)}
      >
        <button type="button" class="ev-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        <h2 class="ev-sheet-title">{props.name}</h2>
        <div class="mp-body">
          <NowPlaying displayId={displayId} player={p} ctl={ctl} canAct={canAct} />
          {isMa && (
            <section class="mp-browse">
              <div class="mp-tabs" role="tablist">
                {TABS.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} class={`mp-tab ${tab === t.id ? "is-on" : ""}`} onClick={() => setTab(t.id)}>
                    {t.label}
                  </button>
                ))}
              </div>
              {tab === "queue" && <QueueList displayId={displayId} player={p} ctl={ctl} canAct={canAct} />}
              {tab === "search" && <SearchList displayId={displayId} player={p} ctl={ctl} canAct={canAct} />}
              {tab !== "queue" && tab !== "search" && <LibraryList key={tab} displayId={displayId} player={p} ctl={ctl} canAct={canAct} kind={tab} />}
            </section>
          )}
        </div>
      </article>
    </div>
  );
}

function useTick(on: boolean) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [on]);
}

function NowPlaying(props: { displayId: string; player: Player; ctl: PlayerControls; canAct: boolean }) {
  const { player: p, ctl } = props;
  useTick(p.playing);
  const [artFailed, setArtFailed] = useState<string | null>(null);
  const [seekDrag, setSeekDrag] = useState<number | null>(null);
  const [volDrag, setVolDrag] = useState<number | null>(null);
  const disabled = !props.canAct;
  const art = artUrl(props.displayId, p);
  const showArt = art && artFailed !== art;
  const pos = livePosition(p);
  const status = p.unavailable ? "Offline" : p.idle ? (p.state === "off" ? "Off" : "Nothing playing") : null;
  const vol = volDrag ?? (p.volume !== null ? Math.round(p.volume * 100) : null);

  return (
    <section class="mp-now">
      <div class="mp-art">
        {showArt ? (
          <img src={art} alt="" onError={() => setArtFailed(art)} />
        ) : (
          <svg viewBox="0 0 24 24" aria-hidden="true" class="mp-art-placeholder">
            <path d="M9 18V5l11-2v13" />
            <circle cx="6" cy="18" r="3" />
            <circle cx="17" cy="16" r="3" />
          </svg>
        )}
      </div>

      <div class="mp-meta">
        <div class="mp-title">{status ?? (p.title || "Unknown title")}</div>
        {!status && (p.artist || p.album) && <div class="mp-artist">{[p.artist, p.album].filter(Boolean).join(" · ")}</div>}
      </div>

      {!p.idle && p.duration !== null && p.duration > 0 && (
        <div class="mp-progress">
          <input
            type="range"
            min={0}
            max={Math.round(p.duration)}
            value={seekDrag ?? Math.round(pos ?? 0)}
            disabled={disabled || !p.can.seek}
            aria-label="Position"
            onInput={(e) => setSeekDrag(Number((e.target as HTMLInputElement).value))}
            onChange={(e) => {
              setSeekDrag(null);
              run(ctl.seek(Number((e.target as HTMLInputElement).value)));
            }}
          />
          <div class="mp-times">
            <span>{formatDuration(seekDrag ?? pos)}</span>
            <span>{formatDuration(p.duration)}</span>
          </div>
        </div>
      )}

      <div class="mp-transport">
        {p.can.shuffle && (
          <button type="button" class={`mp-btn mp-btn--small ${p.shuffle ? "is-on" : ""}`} aria-pressed={!!p.shuffle} aria-label="Shuffle" disabled={disabled} onClick={() => run(ctl.shuffle(!p.shuffle))}>
            <Icon d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
          </button>
        )}
        {p.can.previous && (
          <button type="button" class="mp-btn" aria-label="Previous" disabled={disabled || p.idle} onClick={() => run(ctl.previous())}>
            <Icon d="M19 20 9 12l10-8v16zM5 19V5" fill />
          </button>
        )}
        {(p.can.play || p.can.pause) && (
          <button type="button" class="mp-btn mp-btn--play" aria-label={p.playing ? "Pause" : "Play"} disabled={disabled} onClick={() => run(ctl.playPause())}>
            {p.playing ? <Icon d="M6 4h4v16H6zM14 4h4v16h-4z" fill /> : <Icon d="M7 4v16l13-8z" fill />}
          </button>
        )}
        {p.can.next && (
          <button type="button" class="mp-btn" aria-label="Next" disabled={disabled || p.idle} onClick={() => run(ctl.next())}>
            <Icon d="M5 4l10 8-10 8V4zM19 5v14" fill />
          </button>
        )}
        {p.can.repeat && (
          <button
            type="button"
            class={`mp-btn mp-btn--small ${p.repeat && p.repeat !== "off" ? "is-on" : ""}`}
            aria-label={`Repeat ${p.repeat ?? "off"}`}
            disabled={disabled}
            onClick={() => run(ctl.repeat(nextRepeat(p.repeat)))}
          >
            <Icon d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3" />
            {p.repeat === "one" && <span class="mp-badge">1</span>}
          </button>
        )}
      </div>

      {(p.can.volume || p.can.mute || p.can.power) && (
        <div class="mp-volume">
          {p.can.mute && (
            <button type="button" class={`mp-btn mp-btn--small ${p.muted ? "is-on" : ""}`} aria-label={p.muted ? "Unmute" : "Mute"} disabled={disabled} onClick={() => run(ctl.mute(!p.muted))}>
              {p.muted ? <Icon d="M11 5 6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" /> : <Icon d="M11 5 6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />}
            </button>
          )}
          {p.can.volume && vol !== null && (
            <>
              <input
                type="range"
                min={0}
                max={100}
                value={vol}
                disabled={disabled}
                aria-label="Volume"
                onInput={(e) => setVolDrag(Number((e.target as HTMLInputElement).value))}
                onChange={(e) => {
                  setVolDrag(null);
                  run(ctl.setVolume(Number((e.target as HTMLInputElement).value) / 100));
                }}
              />
              <span class="mp-vol-num">{vol}</span>
            </>
          )}
          {p.can.power && (
            <button type="button" class={`mp-btn mp-btn--small ${p.state !== "off" ? "is-on" : ""}`} aria-label={p.state === "off" ? "Turn on" : "Turn off"} disabled={disabled} onClick={() => run(ctl.power())}>
              <Icon d="M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Icon(props: { d: string; fill?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" class={props.fill ? "mp-icon mp-icon--fill" : "mp-icon"}>
      <path d={props.d} />
    </svg>
  );
}

/** One playable row: tap plays it now, + adds it to the end of the queue. */
function ItemRow(props: { item: MediaItem; ctl: PlayerControls; canAct: boolean; flash: (msg: string) => void }) {
  const { item, ctl } = props;
  const play = (enqueue: Enqueue) => {
    if (!props.canAct) return;
    run(ctl.playItem(item, enqueue));
    props.flash(enqueue === "replace" ? `Playing ${item.name}` : `Added ${item.name}`);
  };
  return (
    <li class={`mp-row mp-row--${item.kind}`}>
      <button type="button" class="mp-row-main" disabled={!props.canAct} onClick={() => play("replace")}>
        <Thumb src={item.image} round={item.kind === "artist"} />
        <span class="mp-row-text">
          <span class="mp-row-name">
            {item.favorite && <span class="mp-fav" aria-label="Favorite">♥</span>}
            {item.name}
          </span>
          {item.subtitle && <span class="mp-row-sub">{item.subtitle}</span>}
        </span>
      </button>
      {item.kind !== "radio" && (
        <button type="button" class="mp-row-add" aria-label={`Add ${item.name} to the queue`} disabled={!props.canAct} onClick={() => play("add")}>
          +
        </button>
      )}
    </li>
  );
}

function Thumb(props: { src: string | null; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span class={`mp-thumb ${props.round ? "mp-thumb--round" : ""}`}>
      {props.src && !failed ? <img src={props.src} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span class="mp-thumb-note">♪</span>}
    </span>
  );
}

/** A short "Playing X" note after a tap, so the tap is acknowledged before HA's state catches up. */
function useFlash(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 2500);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg, setMsg];
}

function Status(props: { loading: boolean; error: string; empty: boolean; emptyText: string }) {
  if (props.error) return <p class="mp-note mp-note--error">{props.error}</p>;
  if (props.loading && props.empty) return <p class="mp-note">Loading…</p>;
  if (props.empty) return <p class="mp-note">{props.emptyText}</p>;
  return null;
}

function LibraryList(props: { displayId: string; player: Player; ctl: PlayerControls; canAct: boolean; kind: MediaKind }) {
  const [favorite, setFavorite] = useState(false);
  const [filter, setFilter] = useState("");
  const lib = useLibrary(props.displayId, props.player.entityId, props.kind, favorite);
  const [flash, setFlash] = useFlash();
  const f = filter.trim().toLowerCase();
  const items = (lib.data ?? []).filter((i) => !f || i.name.toLowerCase().includes(f) || i.subtitle.toLowerCase().includes(f));
  return (
    <div class="mp-list-wrap">
      <div class="mp-list-tools">
        <input type="search" class="mp-input" placeholder="Filter" value={filter} onInput={(e) => setFilter((e.target as HTMLInputElement).value)} />
        <button type="button" class={`mp-chip ${favorite ? "is-on" : ""}`} aria-pressed={favorite} onClick={() => setFavorite(!favorite)}>
          ♥ Favorites
        </button>
      </div>
      {flash && <p class="mp-flash">{flash}</p>}
      <Status loading={lib.loading} error={lib.error} empty={items.length === 0} emptyText={favorite ? "No favorites here yet." : "Nothing in the library."} />
      <ul class="mp-list">
        {items.map((i) => (
          <ItemRow key={i.uri} item={i} ctl={props.ctl} canAct={props.canAct} flash={setFlash} />
        ))}
      </ul>
    </div>
  );
}

const SEARCH_GROUPS: { key: keyof SearchResults; label: string }[] = [
  { key: "tracks", label: "Songs" },
  { key: "artists", label: "Artists" },
  { key: "albums", label: "Albums" },
  { key: "playlists", label: "Playlists" },
  { key: "radio", label: "Radio" },
];

function SearchList(props: { displayId: string; player: Player; ctl: PlayerControls; canAct: boolean }) {
  const [query, setQuery] = useState("");
  const res = useSearch(props.displayId, props.player.entityId, query);
  const [flash, setFlash] = useFlash();
  const groups = SEARCH_GROUPS.map((g) => ({ ...g, items: res.data?.[g.key] ?? [] })).filter((g) => g.items.length > 0);
  return (
    <div class="mp-list-wrap">
      <div class="mp-list-tools">
        <input
          type="search"
          class="mp-input"
          placeholder="Songs, artists, albums, playlists"
          value={query}
          enterKeyHint="search"
          onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        />
      </div>
      {flash && <p class="mp-flash">{flash}</p>}
      {query.trim().length >= 2 ? (
        <Status loading={res.loading} error={res.error} empty={groups.length === 0} emptyText={res.loading || !res.data ? "Searching…" : "No matches."} />
      ) : (
        <p class="mp-note">Search your library and music services.</p>
      )}
      {groups.map((g) => (
        <div key={g.key} class="mp-group">
          <h3 class="mp-group-title">{g.label}</h3>
          <ul class="mp-list">
            {g.items.map((i) => (
              <ItemRow key={i.uri} item={i} ctl={props.ctl} canAct={props.canAct} flash={setFlash} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function QueueList(props: { displayId: string; player: Player; ctl: PlayerControls; canAct: boolean }) {
  const { player: p, ctl } = props;
  const q = useQueue(props.displayId, p.entityId, true, `${p.title}|${p.picture}|${p.state}`);
  const items = q.data?.items ?? [];
  return (
    <div class="mp-list-wrap">
      <Status loading={q.loading} error={q.error} empty={items.length === 0} emptyText="The queue is empty. Pick a playlist, or search for something to play." />
      <ul class="mp-list">
        {items.map((i, n) => (
          <li key={i.queueItemId} class={`mp-row ${n === 0 && !p.idle ? "is-current" : ""}`}>
            <button type="button" class="mp-row-main" disabled={!props.canAct} onClick={() => run(ctl.playQueueItem(i.queueItemId))}>
              <Thumb src={i.image} />
              <span class="mp-row-text">
                <span class="mp-row-name">{i.name}</span>
                {i.subtitle && <span class="mp-row-sub">{i.subtitle}</span>}
              </span>
              <span class="mp-row-time">{n === 0 && !p.idle ? (p.playing ? "Now" : "Paused") : formatDuration(i.duration)}</span>
            </button>
          </li>
        ))}
      </ul>
      {q.data && q.data.total > items.length + (q.data.currentIndex ?? 0) && (
        <p class="mp-note">{q.data.total - items.length - (q.data.currentIndex ?? 0)} more in the queue</p>
      )}
    </div>
  );
}
