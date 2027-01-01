import { isUncalledExport } from '@clario/core';
import type { CgraphDocument } from '@clario/schema';
import { escapeText } from './escape.ts';

const MAX_LISTED = 10;

/** Of these actions, the ones that are only there because nothing was found calling the function. */
export const uncalledAmong = (
  doc: Pick<CgraphDocument, 'actions'>,
  actions: readonly string[],
): string[] => {
  const ids = new Set(actions);
  return doc.actions.filter((a) => ids.has(a.id) && isUncalledExport(a)).map((a) => a.id);
};

/** A missed call ends the trail at the function, which would otherwise read as the whole answer. */
export function describeUncalled(
  ids: readonly string[],
  doc: Pick<CgraphDocument, 'actions'>,
  quote: (text: string) => string = escapeText,
): string[] {
  if (ids.length === 0) return [];
  const names = ids
    .slice(0, MAX_LISTED)
    .map((id) => quote(doc.actions.find((action) => action.id === id)?.name ?? id));
  const more = ids.length - names.length;
  const listed = `${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
  return [
    ids.length === 1
      ? `No call to ${listed} was found, so it counts as an action itself. Clario can miss a call, so check who uses it.`
      : `No calls to ${listed} were found, so they count as actions themselves. Clario can miss a call, so check who uses them.`,
  ];
}
