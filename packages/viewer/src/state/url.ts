const ACTION_PARAM = 'a';

/** The action id in `?a=`, or null when there is none worth selecting. */
export function actionFromSearch(search: string): string | null {
  return new URLSearchParams(search).get(ACTION_PARAM) || null;
}

/** `search` with `?a=` set to `actionId`, or removed for null. Other params stay. */
export function searchWithAction(search: string, actionId: string | null): string {
  const params = new URLSearchParams(search);
  if (actionId) params.set(ACTION_PARAM, actionId);
  else params.delete(ACTION_PARAM);
  const next = params.toString();
  return next ? `?${next}` : '';
}
