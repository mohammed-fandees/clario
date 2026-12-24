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
/** The merge switch and the path size float over the top of the drawing. */
const FIT_TOP = 60;

const clampZoom = (k: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, k));

/** Scales content down to fit inside the pane and centres it; small content stays at full size. */
export function fitView(content: Size, pane: Size): View {
  const k = clampZoom(
    Math.min(
      1,
      (pane.width - FIT_MARGIN * 2) / content.width,
      (pane.height - FIT_TOP - FIT_MARGIN) / content.height,
    ),
  );
  return {
    k,
    x: Math.max(0, (pane.width - content.width * k) / 2),
    y: Math.max(Math.min(FIT_TOP, pane.height / 4), (pane.height - content.height * k) / 2),
  };
}

/** Below this, node names are too small to read. */
const READABLE_ZOOM = 0.45;
const FOLLOW_ZOOM = 0.85;
const FOLLOW_MARGIN = 24;

/**
 * The view that shows `box` at a readable size: the same one when it already does. `across` says
 * where in the pane it goes, from the left; a path starts at the side, with room for what follows.
 */
export function bringIntoView(view: View, box: Point & Size, pane: Size, across = 0.5): View {
  const left = view.x + box.x * view.k;
  const top = view.y + box.y * view.k;
  const inSight =
    left >= FOLLOW_MARGIN &&
    top >= FOLLOW_MARGIN &&
    left + box.width * view.k <= pane.width - FOLLOW_MARGIN &&
    top + box.height * view.k <= pane.height - FOLLOW_MARGIN;
  if (inSight && view.k >= READABLE_ZOOM) return view;
  const k = view.k < READABLE_ZOOM ? FOLLOW_ZOOM : view.k;
  return {
    k,
    x: Math.max(FOLLOW_MARGIN - box.x * k, pane.width * across - (box.x + box.width / 2) * k),
    y: pane.height / 2 - (box.y + box.height / 2) * k,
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
