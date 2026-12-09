import type { Point } from './route.ts';

export interface View {
  x: number;
  y: number;
  k: number;
}

export interface Size {
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 2.5;
const FIT_MARGIN = 24;

const clampZoom = (k: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, k));

/** Scales content down to fit inside the pane and centres it; small content stays at full size. */
export function fitView(content: Size, pane: Size): View {
  const k = clampZoom(
    Math.min(
      1,
      (pane.width - FIT_MARGIN * 2) / content.width,
      (pane.height - FIT_MARGIN * 2) / content.height,
    ),
  );
  return {
    k,
    x: Math.max(0, (pane.width - content.width * k) / 2),
    y: Math.max(0, (pane.height - content.height * k) / 2),
  };
}

/** Zooms by `factor` around `anchor` (in pane pixels) so that point stays under the cursor. */
export function zoomAt(view: View, factor: number, anchor: Point): View {
  const k = clampZoom(view.k * factor);
  const ratio = k / view.k;
  return {
    k,
    x: anchor.x - (anchor.x - view.x) * ratio,
    y: anchor.y - (anchor.y - view.y) * ratio,
  };
}
