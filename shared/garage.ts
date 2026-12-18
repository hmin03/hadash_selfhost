/**
 * Entities that come with a ratgdo garage door opener (ESPHome firmware).
 * They share the door's device prefix: cover.ratgdov25i_door →
 * light.ratgdov25i_light, lock.ratgdov25i_lock_remotes,
 * binary_sensor.ratgdov25i_obstruction and so on.
 */
export interface GarageCompanions {
  light: string;
  lockRemotes: string;
  obstruction: string;
  motion: string;
  motor: string;
  openings: string;
}

export function garageCompanions(coverId: string): GarageCompanions | null {
  const [domain, objectId] = coverId.split(".");
  if (domain !== "cover" || !objectId) return null;
  const prefix = objectId.replace(/_door$/, "");
  return {
    light: `light.${prefix}_light`,
    lockRemotes: `lock.${prefix}_lock_remotes`,
    obstruction: `binary_sensor.${prefix}_obstruction`,
    motion: `binary_sensor.${prefix}_motion`,
    motor: `binary_sensor.${prefix}_motor`,
    openings: `sensor.${prefix}_openings`,
  };
}
