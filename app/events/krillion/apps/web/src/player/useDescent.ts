"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
}

export interface Descent {
  depth: number;
  points: number;
  landed: boolean;
}

/**
 * Animates between two depths that both came from the server. It only fills in
 * the frames between them and always finishes on the exact server value.
 * Give the caller a `key` per round to replay it.
 */
export function useDescent(from: number, to: number, points: number): Descent {
  const reduced = usePrefersReducedMotion();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const hold = 650;
    const distance = Math.abs(to - from);
    const duration = distance > 0 ? Math.min(4400, 1300 + distance * 5) : 700;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start - hold) / duration));
      setProgress(p);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [from, to, reduced]);

  if (reduced || progress >= 1) return { depth: to, points, landed: true };
  const eased = progress < 0.5 ? 2 * progress ** 2 : 1 - (-2 * progress + 2) ** 2 / 2;
  return {
    depth: Math.round(from + (to - from) * eased),
    points: Math.round(points * eased),
    landed: false,
  };
}
