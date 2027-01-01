import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChangedSpan, LanguageAdapter, SetupCall } from '@clario/core';
import { type CgraphDocument, edgeBehavior } from '@clario/schema';
import { escapeText } from './escape.ts';
import { adapterOf, LANGUAGES } from './languages.ts';

const MAX_LISTED = 10;

/** A file whose top-level calls are not what they were, and the actions it still sets up. */
export interface SetupChange {
  file: string;
  /** Ids of the actions whose function the file hands over or defines at its top level. */
  actions: string[];
}

/** The calls that are in one list and not in the other, however often each is made. */
function differing(before: readonly SetupCall[], after: readonly SetupCall[]): SetupCall[] {
  const left = [...after];
  const gone = before.filter((call) => {
    const at = left.findIndex(({ text }) => text === call.text);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  return [...gone, ...left];
}

/**
 * Routes and middleware are wired by calls at the top of a file. Taking one out leaves nothing in
 * the map to point at, so the calls are compared with those at the base. A new file has no base:
 * all it sets up is in the map.
 */
export function setupChanges(
  root: string,
  doc: Pick<CgraphDocument, 'modules' | 'edges' | 'actions'>,
  changes: readonly ChangedSpan[],
  before: (file: string) => string | undefined,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): SetupChange[] {
  const results: SetupChange[] = [];
  for (const file of [...new Set(changes.map((change) => change.file))].sort()) {
    const adapter = adapterOf(file, languages);
    if (!adapter || !doc.modules.some((module) => module.id === file)) continue;
    const old = before(file);
    if (old === undefined) continue;
    const changed = differing(
      adapter.setup(file, old),
      adapter.setup(file, readFileSync(join(root, file), 'utf8')),
    );
    if (changed.length === 0) continue;

    const handed = new Set(
      doc.edges.flatMap((edge) =>
        edge.from === `${file}#<module>` && edgeBehavior(edge.kind).follow !== 'on-path'
          ? [edge.to]
          : [],
      ),
    );
    const actions = doc.actions.flatMap((action) => (handed.has(action.entry) ? [action.id] : []));
    // A value made by a chain is often a schema or a query; it sets something up where actions are.
    if (actions.length === 0 && changed.every((call) => call.isValue)) continue;
    results.push({ file, actions });
  }
  return results;
}

/** Changed nodes without the top-level code that `describeSetup` already speaks of. */
export const withoutSetup = (ids: readonly string[], changes: readonly SetupChange[]): string[] => {
  const told = new Set(changes.map(({ file }) => `${file}#<module>`));
  return ids.filter((id) => !told.has(id));
};

/** One sentence per file. `quote` wraps names the output must not interpret. */
export function describeSetup(
  changes: readonly SetupChange[],
  doc: Pick<CgraphDocument, 'actions'>,
  quote: (text: string) => string = escapeText,
): string[] {
  return changes.map(({ file, actions }) => {
    const names = actions.map((id) => quote(doc.actions.find((a) => a.id === id)?.name ?? id));
    const more = names.length - MAX_LISTED;
    const listed = `${names.slice(0, MAX_LISTED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    return `What ${quote(file)} sets up changed. Clario does not trace a route or middleware added or removed there to the actions it affects, so check ${listed || 'what depends on it'}.`;
  });
}
