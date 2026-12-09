import { describe, expect, it } from 'vitest';
import { packetDuration, packetFrame } from '../../src/canvas/packet.ts';

describe('packetDuration', () => {
  it('grows with the length of the edge: 420ms plus 0.8ms per unit', () => {
    expect(packetDuration(0)).toBe(420);
    expect(packetDuration(100)).toBe(500);
    expect(packetDuration(250)).toBe(620);
  });

  it('never exceeds 700ms', () => {
    expect(packetDuration(350)).toBe(700);
    expect(packetDuration(5000)).toBe(700);
  });

  it('is divided by the speed', () => {
    expect(packetDuration(100, 2)).toBe(250);
    expect(packetDuration(100, 0.5)).toBe(1000);
  });
});

describe('packetFrame', () => {
  it('eases in and out with a sine: (1 - cos(pi k)) / 2', () => {
    expect(packetFrame(0).along).toBe(0);
    expect(packetFrame(1).along).toBe(1);
    expect(packetFrame(0.5).along).toBeCloseTo(0.5, 10);
    expect(packetFrame(0.25).along).toBeCloseTo((1 - Math.cos(Math.PI * 0.25)) / 2, 10);
  });

  it('travels the whole edge and never goes backwards', () => {
    let last = -1;
    for (let i = 0; i <= 100; i++) {
      const { along } = packetFrame(i / 100);
      expect(along).toBeGreaterThanOrEqual(last);
      last = along;
    }
    expect(last).toBe(1);
  });

  it('fades in over the first 12% and out over the last 18%', () => {
    expect(packetFrame(0).opacity).toBe(0);
    expect(packetFrame(0.06).opacity).toBeCloseTo(0.5, 10);
    expect(packetFrame(0.12).opacity).toBeCloseTo(1, 10);
    expect(packetFrame(0.5).opacity).toBe(1);
    expect(packetFrame(0.82).opacity).toBeCloseTo(1, 10);
    expect(packetFrame(0.91).opacity).toBeCloseTo(0.5, 10);
    expect(packetFrame(1).opacity).toBe(0);
  });

  it('clamps progress outside 0 to 1', () => {
    expect(packetFrame(-1)).toEqual(packetFrame(0));
    expect(packetFrame(2)).toEqual(packetFrame(1));
  });
});
