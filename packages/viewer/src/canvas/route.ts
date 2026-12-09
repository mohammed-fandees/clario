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
