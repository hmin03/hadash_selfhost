import type { ThemeSchedule } from "./types.js";

export interface SunLike {
  state: string;
  attributes: Record<string, unknown>;
}

const parse = (v: unknown) => (typeof v === "string" ? new Date(v) : null);

/**
 * Whether a display should be dark right now.
 *
 * "auto" follows sun.sun. The offset (minutes) shifts both sunset and
 * sunrise: -30 goes dark 30 minutes before sunset and turns light 30 minutes
 * before sunrise. Without sun data it falls back to 7 PM to 7 AM.
 */
export function isDark(schedule: ThemeSchedule, sun: SunLike | undefined, now: Date): boolean {
  if (schedule.mode === "light") return false;
  if (schedule.mode === "dark") return true;

  const offsetMs = schedule.offsetMin * 60_000;
  const nextSetting = parse(sun?.attributes.next_setting);
  const nextRising = parse(sun?.attributes.next_rising);
  if (!sun || !nextSetting || !nextRising || Number.isNaN(nextSetting.getTime()) || Number.isNaN(nextRising.getTime())) {
    const h = now.getHours();
    return h >= 19 || h < 7;
  }

  if (sun.state === "above_horizon") {
    // Day. Go dark once we're within the offset of the coming sunset.
    if (now.getTime() >= nextSetting.getTime() + offsetMs) return true;
    // Positive offset: stay dark a little after sunrise. The last sunrise is
    // about 24h before the next one.
    const lastRising = nextRising.getTime() - 86_400_000;
    return offsetMs > 0 && now.getTime() < lastRising + offsetMs;
  }

  // Night. Turn light once we're within the offset of the coming sunrise.
  if (now.getTime() >= nextRising.getTime() + offsetMs) return false;
  // Positive offset: stay light a little after sunset.
  const lastSetting = nextSetting.getTime() - 86_400_000;
  return !(offsetMs > 0 && now.getTime() < lastSetting + offsetMs);
}
