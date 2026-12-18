/**
 * Decide which client messages the HA proxy forwards.
 *
 * Dashboards can read state freely, but can only call services on entities
 * configured for that display. Anything that could change HA's configuration
 * is refused, since the proxy authenticates with the admin's token.
 */

const READ_ONLY_TYPES = new Set([
  "ping",
  "supported_features",
  "get_states",
  "get_config",
  "get_services",
  "subscribe_entities",
  "unsubscribe_events",
  "render_template",
  "weather/subscribe_forecast",
]);

const ALLOWED_EVENT_TYPES = new Set([
  "state_changed",
  "component_loaded",
  "core_config_updated",
  "service_registered",
  "service_removed",
]);

function toList(v: unknown): unknown[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/** Returns null when the message may be forwarded, or a reason it was refused. */
export function rejectReason(msg: Record<string, unknown>, allowed: Set<string>): string | null {
  const type = msg.type;
  if (typeof type !== "string") return "Message has no type";
  if (type === "auth") return "Authentication is handled by the dashboard server";
  if (READ_ONLY_TYPES.has(type)) return null;

  if (type === "subscribe_events") {
    const ev = msg.event_type;
    return typeof ev === "string" && ALLOWED_EVENT_TYPES.has(ev)
      ? null
      : "Only state and config events can be subscribed to";
  }

  if (type === "call_service") {
    const target = (msg.target ?? {}) as Record<string, unknown>;
    const data = (msg.service_data ?? {}) as Record<string, unknown>;
    if (toList(target.area_id).length || toList(target.device_id).length || toList(target.floor_id).length || toList(target.label_id).length) {
      return "Services must target entities, not areas or devices";
    }
    if (toList(data.area_id).length || toList(data.device_id).length) {
      return "Services must target entities, not areas or devices";
    }
    const ids = [...toList(target.entity_id), ...toList(data.entity_id)];
    if (ids.length === 0) return "Services must target at least one entity";
    for (const id of ids) {
      if (typeof id !== "string" || id === "all") return "Invalid entity target";
      if (!allowed.has(id)) return `${id} is not configured for this display`;
    }
    return null;
  }

  return `Message type ${type} is not allowed from dashboards`;
}
