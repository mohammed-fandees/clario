import { describe, expect, it } from 'vitest';
import { nextSpeed, speedLabel, stepDelay } from '../../src/playback/speed.ts';

describe('speed', () => {
  it('cycles 1x, 2x, 0.5x and back', () => {
    expect(nextSpeed(1)).toBe(2);
    expect(nextSpeed(2)).toBe(0.5);
    expect(nextSpeed(0.5)).toBe(1);
  });

  it('goes back to 1x from a speed it does not know', () => {
    expect(nextSpeed(7)).toBe(1);
  });

  it('labels each speed', () => {
    expect(['1x', '2x', '0.5x']).toEqual([1, 2, 0.5].map(speedLabel));
  });

  it('waits 900ms between steps at 1x, scaled by speed', () => {
    expect(stepDelay(1)).toBe(900);
    expect(stepDelay(2)).toBe(450);
    expect(stepDelay(0.5)).toBe(1800);
  });
});
