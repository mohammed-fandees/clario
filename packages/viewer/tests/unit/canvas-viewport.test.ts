import { describe, expect, it } from 'vitest';
import { bringIntoView, fitView, MAX_ZOOM, MIN_ZOOM, zoomAt } from '../../src/canvas/viewport.ts';

describe('fitView', () => {
  it('centres content that fits, at full size', () => {
    const view = fitView({ width: 400, height: 200 }, { width: 1000, height: 600 });
    expect(view.k).toBe(1);
    expect(view.x).toBe(300);
    expect(view.y).toBe(200);
  });

  it('shrinks content to fit with a margin', () => {
    const view = fitView({ width: 2000, height: 400 }, { width: 1000, height: 600 });
    expect(view.k).toBeCloseTo((1000 - 48) / 2000, 5);
    expect(view.x).toBeGreaterThanOrEqual(0);
  });

  it('leaves room at the top for the controls that float over the drawing', () => {
    const view = fitView({ width: 400, height: 2000 }, { width: 1000, height: 600 });
    expect(view.y).toBeGreaterThanOrEqual(56);
    expect(view.y + 2000 * view.k).toBeLessThanOrEqual(600 - 24 + 0.001);
  });

  it('never zooms past 1 to fill the space', () => {
    expect(fitView({ width: 10, height: 10 }, { width: 5000, height: 5000 }).k).toBe(1);
  });

  it('never goes below the minimum zoom', () => {
    expect(fitView({ width: 90000, height: 90000 }, { width: 500, height: 500 }).k).toBe(MIN_ZOOM);
  });
});

describe('zoomAt', () => {
  const view = { x: 100, y: 50, k: 1 };

  it('keeps the point under the cursor fixed', () => {
    const next = zoomAt(view, 2, { x: 300, y: 250 });
    const before = { x: (300 - view.x) / view.k, y: (250 - view.y) / view.k };
    const after = { x: (300 - next.x) / next.k, y: (250 - next.y) / next.k };
    expect(next.k).toBe(2);
    expect(after.x).toBeCloseTo(before.x, 8);
    expect(after.y).toBeCloseTo(before.y, 8);
  });

  it('clamps to the zoom limits', () => {
    expect(zoomAt(view, 100, { x: 0, y: 0 }).k).toBe(MAX_ZOOM);
    expect(zoomAt(view, 0.001, { x: 0, y: 0 }).k).toBe(MIN_ZOOM);
  });
});

describe('bringIntoView', () => {
  const pane = { width: 1000, height: 600 };
  const box = { x: 100, y: 100, width: 176, height: 58 };

  it('leaves the view alone when the box is in sight and readable', () => {
    const view = { x: 0, y: 0, k: 1 };
    expect(bringIntoView(view, box, pane)).toBe(view);
  });

  it('centres a box that is out of sight, at the same zoom', () => {
    const next = bringIntoView({ x: 0, y: -900, k: 1 }, box, pane);
    expect(next.k).toBe(1);
    expect(next.x + (box.x + box.width / 2) * next.k).toBeCloseTo(500, 6);
    expect(next.y + (box.y + box.height / 2) * next.k).toBeCloseTo(300, 6);
  });

  it('zooms in when names are too small to read', () => {
    expect(bringIntoView({ x: 0, y: 0, k: 0.25 }, box, pane).k).toBeGreaterThan(0.7);
  });
});
