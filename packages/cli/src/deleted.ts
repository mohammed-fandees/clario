import { posix } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { escapeText } from './escape.ts';
import { adapterOf } from './languages.ts';

const MAX_LISTED = 10;
const UNRESOLVED = 'unresolved:';

/** A deleted file, and the files whose import of it now leads nowhere. */
export interface StillImported {
  file: string;
  by: string[];
}

/** `src/lib/one.ts` and `src/lib/one/index.ts` are both imported as `src/lib/one`. */
const bare = (path: string): string =>
  (adapterOf(path) ? path.slice(0, path.lastIndexOf('.')) : path).replace(/\/index$/, '');

/**
 * Whether an import that leads nowhere was of this file. Aliases are not known here, so after the
 * alias the rest of the path has to match: `@/lib/one` and `src/lib/one.ts`.
 */
function pointsAt(specifier: string, importer: string, file: string): boolean {
  if (specifier.startsWith('.')) {
    return bare(posix.join(posix.dirname(importer), specifier)) === bare(file);
  }
  const rest = bare(specifier.slice(specifier.indexOf('/') + 1));
  return specifier.includes('/') && `/${bare(file)}`.endsWith(`/${rest}`);
}

export function stillImported(
  doc: Pick<CgraphDocument, 'modules'>,
  deleted: readonly string[],
): StillImported[] {
  const lost = doc.modules.flatMap((module) =>
    module.imports.flatMap(({ from }) =>
      from.startsWith(UNRESOLVED) ? [{ by: module.id, to: from.slice(UNRESOLVED.length) }] : [],
    ),
  );
  return deleted.flatMap((file) => {
    const by = lost.filter((item) => pointsAt(item.to, item.by, file)).map((item) => item.by);
    return by.length > 0 ? [{ file, by: [...new Set(by)].sort() }] : [];
  });
}

export function describeStillImported(
  found: readonly StillImported[],
  quote: (text: string) => string = escapeText,
): string[] {
  const shown = found.slice(0, MAX_LISTED).map(({ file, by }) => {
    const more = by.length - MAX_LISTED;
    const names = `${by.slice(0, MAX_LISTED).map(quote).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    return `${quote(file)} is gone, but ${names} still import${by.length === 1 ? 's' : ''} it.`;
  });
  const more = found.length - shown.length;
  return more > 0
    ? [...shown, `${more} more deleted file${more === 1 ? ' is' : 's are'} still imported.`]
    : shown;
}

/** What to say when no function changed: with files gone, that does not mean nothing is affected. */
export function describeNoFunctions(hasDeleted: boolean, notes: readonly string[]): string {
  const start = hasDeleted
    ? 'No functions changed in the files that are left.'
    : 'No functions changed';
  if (notes.length > 0) return `${hasDeleted ? start : `${start}.`} ${notes.join(' ')}`;
  return hasDeleted
    ? `${start} Check what used the deleted code.`
    : `${start}, so no actions are affected.`;
}
