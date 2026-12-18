import { useEffect, useMemo, useState } from "preact/hooks";
import { Fish, Heart, Mascot, Paw, WalkingCat } from "./art.js";

/**
 * Ambience for the cats theme: paw prints that drift and fade, a kitten that
 * strolls along the bottom now and then, and treats flying out when a task is
 * finished. Everything animates with transform/opacity only, so a low-end
 * tablet's GPU does the work.
 */

/** Deterministic pseudo-random numbers so the background doesn't jump on re-render. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const PAW_COLORS = ["#f7c6a3", "#f9c9d6", "#d9cdf5", "#c8e3f7"];

export function CatWorld() {
  const paws = useMemo(() => {
    const rnd = seeded(11);
    return Array.from({ length: 18 }, (_, i) => ({
      key: i,
      left: `${rnd() * 96}%`,
      top: `${rnd() * 92}%`,
      size: `${1.6 + rnd() * 1.6}rem`,
      rot: `${-40 + rnd() * 80}deg`,
      delay: `${-rnd() * 10}s`,
      dur: `${8 + rnd() * 6}s`,
      color: PAW_COLORS[i % PAW_COLORS.length]!,
    }));
  }, []);
  const [walk, setWalk] = useState<number | null>(null);

  useEffect(() => {
    const first = setTimeout(() => setWalk(Date.now()), 4_000);
    const t = setInterval(() => setWalk(Date.now()), 45_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  return (
    <div class="cats-world" aria-hidden="true">
      {paws.map((p) => (
        <span key={p.key} class="cats-paw" style={{ left: p.left, top: p.top, "--rot": p.rot, animationDelay: p.delay, animationDuration: p.dur }}>
          <Paw size={p.size} color={p.color} />
        </span>
      ))}
      {walk && (
        <span key={walk} class="cats-walker" onAnimationEnd={(e) => e.target === e.currentTarget && setWalk(null)}>
          <WalkingCat />
        </span>
      )}
    </div>
  );
}

export interface Burst {
  id: number;
  x: number;
  y: number;
}

/** Hearts, paws and fish popping out from where a task was tapped. */
export function Bursts(props: { bursts: Burst[] }) {
  return (
    <div class="cats-bursts" aria-hidden="true">
      {props.bursts.map((b) => (
        <div key={b.id} class="cats-burst" style={{ left: `${b.x}px`, top: `${b.y}px` }}>
          {Array.from({ length: 9 }, (_, i) => {
            const a = (i / 9) * Math.PI * 2 - Math.PI / 2;
            const r = 70 + (i % 3) * 22;
            return (
              <span key={i} style={{ "--dx": `${Math.cos(a) * r}px`, "--dy": `${Math.sin(a) * r - 30}px` } as Record<string, string>}>
                {i % 3 === 0 ? <Heart size="1.6rem" /> : i % 3 === 1 ? <Paw size="1.4rem" color="#ff9db5" /> : <Fish size="1.9rem" />}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Big happy cat when every task is done. */
export function Purrfect(props: { onDone: () => void }) {
  return (
    <div class="cats-party" onAnimationEnd={(e) => e.target === e.currentTarget && props.onDone()}>
      <div class="cats-party-card">
        <Mascot mood="happy" size="11rem" class="cats-party-cat" />
        <span>Purr-fect!</span>
        <small>Every task is done!</small>
      </div>
      {Array.from({ length: 14 }, (_, i) => (
        <span
          key={i}
          class="cats-confetti"
          style={{ left: `${(i * 7.3) % 100}%`, animationDelay: `${(i % 5) * 0.15}s`, "--rot": `${(i * 47) % 360}deg` } as Record<string, string>}
        >
          {i % 2 ? <Heart size="1.8rem" color={i % 4 === 1 ? "#ffd54a" : "#ff6f91"} /> : <Paw size="1.6rem" color={i % 4 === 0 ? "#b39bff" : "#7cc6ff"} />}
        </span>
      ))}
    </div>
  );
}
