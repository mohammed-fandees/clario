import { describe, expect, it } from 'vitest';
import { arrowHead, badgeAnchor, midpoint, roundedPath } from '../../src/canvas/route.ts';

describe('roundedPath', () => {
  it('draws a straight run as a line', () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
      ]),
    ).toBe('M0 0L40 0');
  });

  it('rounds each corner with a quadratic curve', () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 40 },
      ],
      10,
    );
    expect(d).toBe('M0 0L30 0Q40 0 40 10L40 40');
  });

  it('shrinks the radius so a short segment is never overrun', () => {
    const d = roundedPath(
      [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 8, y: 40 },
      ],
      10,
    );
    expect(d).toBe('M0 0L4 0Q8 0 8 4L8 40');
  });

  it('starts and ends exactly on the first and last point', () => {
    const d = roundedPath([
      { x: 3, y: 4 },
      { x: 50, y: 4 },
      { x: 50, y: 90 },
      { x: 120, y: 90 },
    ]);
    expect(d.startsWith('M3 4')).toBe(true);
    expect(d.endsWith('L120 90')).toBe(true);
  });

  it('skips repeated points', () => {
    expect(
      roundedPath([
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 20, y: 0 },
      ]),
    ).toBe('M0 0L20 0');
  });

  it('is empty without points', () => {
    expect(roundedPath([])).toBe('');
  });
});

describe('arrowHead', () => {
  it('points along the last segment', () => {
    expect(
      arrowHead([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
    ).toBe('M100 0L93 -4L93 4Z');
  });

  it('follows the final direction after a bend', () => {
    expect(
      arrowHead([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 80 },
      ]),
    ).toBe('M50 80L54 73L46 73Z');
  });

  it('is empty for a single point', () => {
    expect(arrowHead([{ x: 1, y: 1 }])).toBe('');
  });
});

describe('midpoint', () => {
  it('is the middle of a straight run', () => {
    expect(
      midpoint([
        { x: 0, y: 10 },
        { x: 100, y: 10 },
      ]),
    ).toEqual({ x: 50, y: 10 });
  });

  it('follows the route round a corner, not the straight line between its ends', () => {
    expect(
      midpoint([
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 40 },
        { x: 100, y: 40 },
      ]),
    ).toEqual({ x: 60, y: 10 });
  });

  it('is the single point of a route with no length', () => {
    expect(midpoint([{ x: 5, y: 5 }])).toEqual({ x: 5, y: 5 });
  });
});

describe('badgeAnchor', () => {
  const route = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 40, y: 50 },
    { x: 140, y: 50 },
  ];

  it('sits on the last stretch, short of the arrowhead, where one arrow is told from the rest', () => {
    expect(badgeAnchor(route, 60)).toEqual({ x: 80, y: 50 });
  });

  it('falls back to the middle of the route when the last stretch is too short', () => {
    expect(badgeAnchor(route, 120)).toEqual(midpoint(route));
  });
});
