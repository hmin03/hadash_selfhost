import { describe, expect, it } from "vitest";
import { rejectReason } from "../server/src/ha/filter.js";

const allowed = new Set(["light.kids_room", "calendar.family"]);

describe("HA proxy filter", () => {
  it("allows reads", () => {
    for (const type of ["get_states", "subscribe_entities", "ping", "supported_features"]) {
      expect(rejectReason({ id: 1, type }, allowed)).toBeNull();
    }
    expect(rejectReason({ id: 1, type: "subscribe_events", event_type: "state_changed" }, allowed)).toBeNull();
  });

  it("refuses config changes, auth, and subscribing to all events", () => {
    expect(rejectReason({ id: 1, type: "config/entity_registry/update" }, allowed)).not.toBeNull();
    expect(rejectReason({ type: "auth", access_token: "x" }, allowed)).not.toBeNull();
    expect(rejectReason({ id: 1, type: "subscribe_events" }, allowed)).not.toBeNull();
    expect(rejectReason({ id: 1, type: "execute_script", sequence: [] }, allowed)).not.toBeNull();
  });

  it("only allows services on this display's entities", () => {
    const call = (extra: Record<string, unknown>) => ({ id: 2, type: "call_service", domain: "light", service: "toggle", ...extra });
    expect(rejectReason(call({ target: { entity_id: "light.kids_room" } }), allowed)).toBeNull();
    expect(rejectReason(call({ service_data: { entity_id: ["light.kids_room"] } }), allowed)).toBeNull();
    expect(rejectReason(call({ target: { entity_id: "light.garage" } }), allowed)).toMatch(/not configured/);
    expect(rejectReason(call({ target: { entity_id: ["light.kids_room", "lock.front_door"] } }), allowed)).not.toBeNull();
    expect(rejectReason(call({ target: { entity_id: "all" } }), allowed)).not.toBeNull();
    expect(rejectReason(call({ target: { area_id: "kids" } }), allowed)).not.toBeNull();
    expect(rejectReason(call({}), allowed)).not.toBeNull();
  });
});
