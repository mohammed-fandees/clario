const ACTION_PARAM = 'a';
const STEP_PARAM = 's';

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
