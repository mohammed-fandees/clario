/** Longer edges take longer, up to 700ms, so short and long hops feel like the same speed. */
export const packetDuration = (length: number, speed = 1): number =>
  Math.min(700, 420 + length * 0.8) / speed;

/**
 * Where the argument packet is `k` (0 to 1) of the way through its trip: a sine ease
 * over the whole edge, fading in over the first 12% and out over the last 18%.
 */
export function packetFrame(k: number): { along: number; opacity: number } {
  const t = Math.max(0, Math.min(1, k));
  return {
    along: (1 - Math.cos(Math.PI * t)) / 2,
    opacity: Math.max(0, Math.min(1, t / 0.12, (1 - t) / 0.18)),
  };
}
