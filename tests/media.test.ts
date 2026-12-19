import type { HassEntities } from "home-assistant-js-websocket";
import { describe, expect, it } from "vitest";
import { formatDuration } from "../shared/media.js";
import { opensSheet, toTile } from "../web/src/display/controls.js";
import { artUrl, livePosition, nextRepeat, readPlayer } from "../web/src/display/media.js";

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
});
