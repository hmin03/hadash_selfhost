import type { AlertSound } from "../../../shared/types.js";

/**
 * Alert sounds, synthesized with the Web Audio API. Nothing is downloaded,
 * so there are no audio files to license or cache.
 *
 * Kiosk browsers usually block audio until someone touches the page. The one
 * shared AudioContext starts "suspended" there; `unlockAudio` resumes it on
 * the first tap, and `audioBlocked` says whether that tap is still needed.
 */

export const SOUND_LABELS: Record<AlertSound, string> = {
  none: "No sound",
  chime: "Chime",
  ding_dong: "Ding-dong",
  bell: "Bell",
  marimba: "Marimba",
  beep: "Beep",
  triple_beep: "Triple beep",
  sonar: "Sonar ping",
  alarm: "Alarm (two-tone)",
  siren: "Siren",
  klaxon: "Klaxon",
};

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  return ctx;
}

/** True while the browser still needs a tap before it will play sound. */
export function audioBlocked(): boolean {
  const c = context();
  return c !== null && c.state !== "running";
}

/** Resume audio; call from a tap or key press. Resolves to whether it's running. */
export async function unlockAudio(): Promise<boolean> {
  const c = context();
  if (!c) return false;
  if (c.state !== "running") {
    try {
      await c.resume();
    } catch {
      /* still blocked */
    }
  }
  return c.state === "running";
}

type Voice = {
  type: OscillatorType;
  /** Start time and length in seconds, relative to the sound's start. */
  at: number;
  dur: number;
  /** Frequency in Hz, or [from, to] for a linear sweep. */
  freq: number | [number, number];
  gain?: number;
  /** "pluck" decays like a struck bell; "flat" holds with short ramps. */
  env?: "pluck" | "flat";
};

const note = (f: number, at: number, dur: number, gain = 1): Voice[] => [
  // A bright partial over the fundamental makes it read as a bell.
  { type: "sine", freq: f, at, dur, gain, env: "pluck" },
  { type: "sine", freq: f * 2.76, at, dur: dur * 0.4, gain: gain * 0.25, env: "pluck" },
];

const RECIPES: Record<Exclude<AlertSound, "none">, Voice[]> = {
  chime: [...note(1046.5, 0, 1.2), ...note(1318.5, 0.18, 1.2), ...note(1568, 0.36, 1.6)],
  ding_dong: [...note(659.3, 0, 1.4), ...note(523.3, 0.55, 1.8)],
  bell: [...note(880, 0, 2.2), { type: "sine", freq: 1760 * 1.19, at: 0, dur: 0.8, gain: 0.15, env: "pluck" }],
  marimba: [0, 0.14, 0.28, 0.42].flatMap((at, i) => [
    { type: "sine" as const, freq: [523.3, 659.3, 784, 1046.5][i]!, at, dur: 0.45, env: "pluck" as const },
    { type: "sine" as const, freq: [523.3, 659.3, 784, 1046.5][i]! * 4, at, dur: 0.08, gain: 0.2, env: "pluck" as const },
  ]),
  beep: [{ type: "square", freq: 1000, at: 0, dur: 0.35, gain: 0.35, env: "flat" }],
  triple_beep: [0, 0.22, 0.44].map((at) => ({ type: "square" as const, freq: 1400, at, dur: 0.14, gain: 0.35, env: "flat" as const })),
  sonar: [
    { type: "sine", freq: [1300, 1200], at: 0, dur: 1.6, env: "pluck" },
    { type: "sine", freq: [1300, 1200], at: 0.45, dur: 1.2, gain: 0.25, env: "pluck" },
  ],
  alarm: [0, 0.45, 0.9, 1.35].map((at, i) => ({
    type: "sawtooth" as const,
    freq: i % 2 === 0 ? 960 : 770,
    at,
    dur: 0.45,
    gain: 0.3,
    env: "flat" as const,
  })),
  siren: [
    { type: "triangle", freq: [600, 1400], at: 0, dur: 0.9, gain: 0.7, env: "flat" },
    { type: "triangle", freq: [1400, 600], at: 0.9, dur: 0.9, gain: 0.7, env: "flat" },
  ],
  klaxon: [0, 0.55].flatMap((at) => [
    { type: "sawtooth" as const, freq: [380, 330] as [number, number], at, dur: 0.42, gain: 0.35, env: "flat" as const },
    { type: "square" as const, freq: [190, 165] as [number, number], at, dur: 0.42, gain: 0.2, env: "flat" as const },
  ]),
};

/** Length of a sound in seconds, so callers know when it has finished. */
export function soundLength(sound: AlertSound): number {
  if (sound === "none") return 0;
  return Math.max(...RECIPES[sound].map((v) => v.at + v.dur));
}

/** Play a sound now at 0 to 100 volume. Silently does nothing while audio is blocked. */
export function playSound(sound: AlertSound, volume = 80): void {
  if (sound === "none") return;
  const c = context();
  if (!c || c.state !== "running") return;
  const master = c.createGain();
  // Perceived loudness is roughly logarithmic; square the slider.
  master.gain.value = Math.pow(Math.min(100, Math.max(0, volume)) / 100, 2) * 0.6;
  master.connect(c.destination);
  const t0 = c.currentTime + 0.02;
  for (const v of RECIPES[sound]) {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = v.type;
    const start = t0 + v.at;
    const end = start + v.dur;
    if (Array.isArray(v.freq)) {
      osc.frequency.setValueAtTime(v.freq[0], start);
      osc.frequency.linearRampToValueAtTime(v.freq[1], end);
    } else {
      osc.frequency.setValueAtTime(v.freq, start);
    }
    const peak = v.gain ?? 1;
    g.gain.setValueAtTime(0, start);
    if (v.env === "flat") {
      g.gain.linearRampToValueAtTime(peak, start + 0.01);
      g.gain.setValueAtTime(peak, end - 0.02);
      g.gain.linearRampToValueAtTime(0, end);
    } else {
      g.gain.linearRampToValueAtTime(peak, start + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
    }
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(end + 0.05);
  }
  setTimeout(() => master.disconnect(), (soundLength(sound) + 0.5) * 1000);
}
