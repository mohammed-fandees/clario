export interface Point {
  x: number;
  y: number;
}

const fmt = (value: number) => String(Math.round(value * 100) / 100);
const pair = (p: Point) => `${fmt(p.x)} ${fmt(p.y)}`;

/** An SVG path through `points` with each corner rounded by up to `radius`. */
export function roundedPath(points: readonly Point[], radius = 10): string {
  const pts = points.filter(
    (p, i) => i === 0 || p.x !== points[i - 1]?.x || p.y !== points[i - 1]?.y,
  );
  const [first] = pts;
  if (!first) return '';

  let d = `M${pair(first)}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1] as Point;
    const corner = pts[i] as Point;
    const next = pts[i + 1];
    if (!next) {
      d += `L${pair(corner)}`;
      break;
    }
    const before = Math.hypot(prev.x - corner.x, prev.y - corner.y);
    const after = Math.hypot(next.x - corner.x, next.y - corner.y);
    const r = Math.min(radius, before / 2, after / 2);
    const a = {
      x: corner.x + ((prev.x - corner.x) / before) * r,
      y: corner.y + ((prev.y - corner.y) / before) * r,
    };
    const b = {
      x: corner.x + ((next.x - corner.x) / after) * r,
      y: corner.y + ((next.y - corner.y) / after) * r,
    };
    d += `L${pair(a)}Q${pair(corner)} ${pair(b)}`;
  }
  return d;
}

/** A small filled triangle at the end of the route, pointing the way the route arrives. */
export function arrowHead(points: readonly Point[], length = 7, half = 4): string {
  const tip = points.at(-1);
  const from = points.findLast((p) => p.x !== tip?.x || p.y !== tip?.y);
  if (!tip || !from) return '';
  const run = Math.hypot(tip.x - from.x, tip.y - from.y);
  const dx = (tip.x - from.x) / run;
  const dy = (tip.y - from.y) / run;
  const base = { x: tip.x - dx * length, y: tip.y - dy * length };
  const a = { x: base.x + dy * half, y: base.y - dx * half };
  const b = { x: base.x - dy * half, y: base.y + dx * half };
  return `M${pair(tip)}L${pair(a)}L${pair(b)}Z`;
}

/** The point halfway along the route, measured along its segments. */
export function midpoint(points: readonly Point[]): Point {
  const first = points[0];
  if (!first) return { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(
      (points[i] as Point).x - (points[i - 1] as Point).x,
      (points[i] as Point).y - (points[i - 1] as Point).y,
    );
  }
  let left = total / 2;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const run = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= run && run > 0) {
      const k = left / run;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
    left -= run;
  }
  return first;
}

/**
 * Where a count badge goes: on the final stretch into the callee, `inset` back from the tip,
 * since the middle of a route is often shared with other arrows. Short stretches use the middle.
 */
export function badgeAnchor(points: readonly Point[], inset: number): Point {
  const tip = points.at(-1);
  const before = points.at(-2);
  if (!tip || !before) return midpoint(points);
  const run = Math.hypot(tip.x - before.x, tip.y - before.y);
  if (run < inset * 1.5) return midpoint(points);
  const k = inset / run;
  return { x: tip.x - (tip.x - before.x) * k, y: tip.y - (tip.y - before.y) * k };
}
