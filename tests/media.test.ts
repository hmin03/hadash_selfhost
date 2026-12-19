import type { HassEntities } from "home-assistant-js-websocket";
import { describe, expect, it } from "vitest";
import { formatDuration } from "../shared/media.js";
import { displayTiles, maTile, opensSheet, toTile } from "../web/src/display/controls.js";
import { artUrl, fromMaState, livePosition, nextRepeat, readPlayer } from "../web/src/display/media.js";
import type { MaPlayerState } from "../shared/media.js";
import { showsMini } from "../web/src/display/MiniPlayer.js";
import { defaultDisplay } from "../shared/types.js";

const MA_FEATURES = 1 | 2 | 4 | 8 | 16 | 32 | 512 | 16384 | 32768 | 262144;

const entities = (state: string, attributes: Record<string, unknown>) =>
  ({ "media_player.kitchen": { entity_id: "media_player.kitchen", state, attributes, context: { id: "", parent_id: null, user_id: null }, last_changed: "", last_updated: "" } }) as HassEntities;

describe("media player sheet", () => {
  it("opens from media player tiles, which show the playing title", () => {
    const e = entities("playing", { friendly_name: "Kitchen", media_title: "Bohemian Rhapsody" });
    const tile = toTile("media_player.kitchen", e["media_player.kitchen"]);
    expect(opensSheet(tile)).toBe(true);
    expect(tile.stateText).toBe("Bohemian Rhapsody");
    expect(toTile("media_player.kitchen", entities("paused", { media_title: "Song" })["media_player.kitchen"]).stateText).toBe("Paused · Song");
  });

  it("reads what's playing and which controls the player supports", () => {
    const p = readPlayer(
      "media_player.kitchen",
      entities("playing", {
        supported_features: MA_FEATURES,
        media_title: "Innuendo",
        media_artist: "Queen",
        media_album_name: "Innuendo",
        media_duration: 391,
        media_position: 60,
        media_position_updated_at: "2026-12-19T00:00:00Z",
        volume_level: 0.35,
        shuffle: false,
        repeat: "all",
        entity_picture: "/api/media_player_proxy/media_player.kitchen?cache=1",
      }),
    );
    expect(p).toMatchObject({ playing: true, idle: false, title: "Innuendo", artist: "Queen", volume: 0.35, repeat: "all", shuffle: false });
    expect(p.can).toMatchObject({ seek: true, volume: true, next: true, shuffle: true, repeat: true, power: false });
    // Position counts on from the last report while playing, capped at the track length.
    expect(livePosition(p, Date.parse("2026-12-19T00:00:30Z"))).toBe(90);
    expect(livePosition(p, Date.parse("2026-12-19T01:00:00Z"))).toBe(391);
    expect(artUrl("kidS", p)).toBe(`/api/displays/kidS/media/art?entity=media_player.kitchen&v=${encodeURIComponent("/api/media_player_proxy/media_player.kitchen?cache=1")}`);
  });

  it("treats a player with nothing loaded as idle, with no art", () => {
    const p = readPlayer("media_player.kitchen", entities("idle", { supported_features: MA_FEATURES, entity_picture: "/x" }));
    expect(p.idle).toBe(true);
    expect(artUrl("kidS", p)).toBeNull();
    expect(readPlayer("media_player.missing", {}).unavailable).toBe(true);
  });

  it("cycles repeat off, all, one", () => {
    expect([nextRepeat("off"), nextRepeat("all"), nextRepeat("one"), nextRepeat(null)]).toEqual(["all", "one", "off", "all"]);
  });

  it("formats durations", () => {
    expect([formatDuration(187), formatDuration(3723), formatDuration(null), formatDuration(0)]).toEqual(["3:07", "1:02:03", "", "0:00"]);
  });

  it("builds Music Assistant player tiles and sheets from Music Assistant's live state", () => {
    const m: MaPlayerState = {
      id: "ma:kitchen",
      name: "Kitchen speaker",
      available: true,
      powered: true,
      state: "paused",
      title: "Dreams",
      artist: "Fleetwood Mac",
      album: "Rumours",
      image: "/api/media/image/abc",
      duration: 257,
      position: 10,
      positionAt: 1000,
      volume: 40,
      muted: false,
      shuffle: false,
      repeat: "off",
      can: { pause: true, seek: true, volume: true, mute: true, nextPrevious: true, power: false },
    };
    const display = { ...defaultDisplay("kidS", "kidS", "kid", "cats"), entities: ["ma:kitchen", "ma:gone"], entityNames: { "ma:kitchen": "Music" } };
    const [tile, gone] = displayTiles(display, {}, { "ma:kitchen": m });
    expect(tile).toMatchObject({ entityId: "ma:kitchen", name: "Music", kind: "media", active: false, stateText: "Paused · Dreams" });
    expect(opensSheet(tile!)).toBe(true);
    expect(gone).toMatchObject({ unavailable: true, stateText: "Offline" });
    expect(maTile("ma:kitchen", { ...m, powered: false }).stateText).toBe("Off");

    const p = fromMaState("ma:kitchen", m);
    expect(p).toMatchObject({ source: "ma", state: "paused", volume: 0.4, title: "Dreams" });
    expect(p.can).toMatchObject({ seek: true, next: true, shuffle: true, repeat: true, power: false });
    // Music Assistant art is already a display-server URL.
    expect(artUrl("kidS", p)).toBe("/api/media/image/abc");
    expect(fromMaState("ma:gone", undefined).unavailable).toBe(true);

    // The button becomes a mini player while playing, or paused with a track.
    expect(showsMini(p)).toBe(true);
    expect(showsMini(fromMaState("ma:kitchen", { ...m, state: "playing" }))).toBe(true);
    expect(showsMini(fromMaState("ma:kitchen", { ...m, title: "" }))).toBe(false);
    expect(showsMini(fromMaState("ma:kitchen", { ...m, state: "idle" }))).toBe(false);
    expect(showsMini(fromMaState("ma:gone", undefined))).toBe(false);
  });
});
