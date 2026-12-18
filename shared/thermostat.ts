/**
 * Entities that come with an ecobee thermostat added through HomeKit Device
 * (homekit_controller). The climate entity has no presets there; the comfort
 * setting is a separate select, and resuming the schedule is a button. They
 * share the climate entity's object id, e.g. climate.home →
 * select.home_current_mode and button.home_clear_hold.
 */
export function thermostatCompanions(climateId: string): { comfortSelect: string; clearHold: string } | null {
  const [domain, objectId] = climateId.split(".");
  if (domain !== "climate" || !objectId) return null;
  return { comfortSelect: `select.${objectId}_current_mode`, clearHold: `button.${objectId}_clear_hold` };
}
