import type { ViewMode } from '../data/views.ts';

const ACTION_PARAM = 'a';
const STEP_PARAM = 's';
/** One per path a view was entered through, outermost first. */
const TRAIL_PARAM = 'in';
const MODE_PARAM = 'v';

/** The action id in `?a=`, or null when there is none worth selecting. */
export function actionFromSearch(search: string): string | null {
  return new URLSearchParams(search).get(ACTION_PARAM) || null;
}

/** `search` with `?a=` set to `actionId`, or removed for null. Other params stay. */
export function searchWithAction(search: string, actionId: string | null): string {
  const params = new URLSearchParams(search);
  if (actionId) params.set(ACTION_PARAM, actionId);
  else {
    params.delete(ACTION_PARAM);
    params.delete(STEP_PARAM);
  }
  const next = params.toString();
  return next ? `?${next}` : '';
}

/** The step in `?s=`, or 0 when it is missing or not a whole number. */
export function stepFromSearch(search: string): number {
  const raw = new URLSearchParams(search).get(STEP_PARAM);
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : 0;
}

/** `search` with `?s=` set to `step`, or removed at 0. Other params stay. */
export function searchWithStep(search: string, step: number): string {
  const params = new URLSearchParams(search);
  if (step > 0) params.set(STEP_PARAM, String(step));
  else params.delete(STEP_PARAM);
  const next = params.toString();
  return next ? `?${next}` : '';
}

export const trailFromSearch = (search: string): string[] =>
  new URLSearchParams(search).getAll(TRAIL_PARAM);

export const modeFromSearch = (search: string): ViewMode =>
  new URLSearchParams(search).get(MODE_PARAM) === 'combined' ? 'combined' : 'split';

/** `search` with the way to a view and how views are shown. What is usual is left out. */
export function searchWithViews(search: string, trail: readonly string[], mode: ViewMode): string {
  const params = new URLSearchParams(search);
  params.delete(TRAIL_PARAM);
  params.delete(MODE_PARAM);
  for (const id of trail) params.append(TRAIL_PARAM, id);
  if (mode === 'combined') params.set(MODE_PARAM, mode);
  const next = params.toString();
  return next ? `?${next}` : '';
}
