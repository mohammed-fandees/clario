const SPEEDS = [1, 2, 0.5] as const;

/** Playback goes 1x, then 2x, then 0.5x, then round again. */
export const nextSpeed = (speed: number): number =>
  SPEEDS[(SPEEDS.indexOf(speed as (typeof SPEEDS)[number]) + 1) % SPEEDS.length] ?? 1;

export const speedLabel = (speed: number): string => `${speed}x`;

const STEP_MS = 900;

/** How long Play rests on a step before moving to the next. */
export const stepDelay = (speed: number): number => STEP_MS / speed;
