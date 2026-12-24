import type { CgraphDocument } from '@clario/schema';
import { escapeText } from './escape.ts';
import { shortName } from './query.ts';

const MAX_LISTED = 10;

/**
 * Changed code that no action is known to run. Static analysis misses calls, so this says what
 * to check instead of letting "none" read as "safe". Top-level code is only worth a line when
 * the change hit no action at all: an edited import touches it in almost every pull request.
 */
export function describeUnmapped(
  ids: readonly string[],
  doc: Pick<CgraphDocument, 'nodes'>,
  hitActions: boolean,
  quote: (text: string) => string = escapeText,
): string[] {
  if (ids.length === 0) return [];
  const nodes = new Map(doc.nodes.map((node) => [node.id, node]));
  const isTopLevel = (id: string) => nodes.get(id)?.kind === 'module-init';
  const functions = ids.filter((id) => !isTopLevel(id));
  const shown = functions.length > 0 ? functions : hitActions ? [] : ids;
  if (shown.length === 0) return [];
  const names = shown.slice(0, MAX_LISTED).map((id) => {
    const file = quote(nodes.get(id)?.module ?? id);
    return isTopLevel(id) ? `the top-level code of ${file}` : `${quote(shortName(id))} (${file})`;
  });
  const more = shown.length - names.length;
  return [
    `No known path runs ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}. Clario can miss a call, so check who uses ${shown.length === 1 ? 'it' : 'them'}.`,
  ];
}
