import { useEffect, useMemo, useState } from "preact/hooks";
import { Pixel } from "./pixels.js";

/**
 * Dark-world ambience for the RPG theme. All of it is original: a drifting
 * grid, twinkling pixel stars, occasional shooting stars, and bursts when a
 * quest is finished. Everything animates with transform/opacity only, so
 * the S6 Lite's GPU does the work.
 */

const STAR = [".W.", "WYW", ".W."];
const SPARK = ["..Y..", "..Y..", "YYWYY", "..Y..", "..Y.."];

/** Deterministic pseudo-random numbers so the starfield doesn't jump on re-render. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function DarkWorld() {
  const stars = useMemo(() => {
    const rnd = seeded(7);
    return Array.from({ length: 28 }, (_, i) => ({
      key: i,
      left: `${rnd() * 100}%`,
      top: `${rnd() * 100}%`,
      size: `${0.5 + rnd() * 0.7}rem`,
      delay: `${-rnd() * 6}s`,
      dur: `${3 + rnd() * 4}s`,
    }));
  }, []);
  const [shoot, setShoot] = useState<{ id: number; top: string } | null>(null);

  useEffect(() => {
    const rnd = seeded(Date.now() % 100000);
    const t = setInterval(() => setShoot({ id: Date.now(), top: `${5 + rnd() * 40}%` }), 40_000);
    return () => clearInterval(t);
  }, []);

  return (
    <div class="rpg-world" aria-hidden="true">
      <div class="rpg-grid" />
      <div class="rpg-fog" />
      {stars.map((s) => (
        <span key={s.key} class="rpg-star" style={{ left: s.left, top: s.top, animationDelay: s.delay, animationDuration: s.dur }}>
          <Pixel rows={STAR} size={s.size} />
        </span>
      ))}
      {shoot && <span key={shoot.id} class="rpg-shoot" style={{ top: shoot.top }} onAnimationEnd={() => setShoot(null)} />}
    </div>
  );
}

export interface Burst {
  id: number;
  x: number;
  y: number;
}

/** Sparks flying out from where a quest was tapped. */
export function Bursts(props: { bursts: Burst[] }) {
  return (
    <div class="rpg-bursts" aria-hidden="true">
      {props.bursts.map((b) => (
        <div key={b.id} class="rpg-burst" style={{ left: `${b.x}px`, top: `${b.y}px` }}>
          {Array.from({ length: 10 }, (_, i) => {
            const a = (i / 10) * Math.PI * 2;
            const r = 70 + (i % 3) * 25;
            return (
              <span key={i} style={{ "--dx": `${Math.cos(a) * r}px`, "--dy": `${Math.sin(a) * r}px` } as Record<string, string>}>
                <Pixel rows={i % 2 ? SPARK : STAR} size={i % 2 ? "1.4rem" : "0.9rem"} />
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Big flashing banner when every quest is done. */
export function LevelUp(props: { onDone: () => void }) {
  return (
    <div class="rpg-levelup" onAnimationEnd={(e) => e.target === e.currentTarget && props.onDone()}>
      <span>LEVEL UP!</span>
    </div>
  );
}
