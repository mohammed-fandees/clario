import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LanguageAdapter, SetupCall } from '@clario/core';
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

/** The calls of `calls` that `others` does not have, however often each is made. */
function missingFrom(others: readonly SetupCall[], calls: readonly SetupCall[]): SetupCall[] {
  const left = others.map(({ text }) => text);
  return calls.filter(({ text }) => {
    const at = left.indexOf(text);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/** `app.use(cors())`: a call inside the statement, after its start, that leads into a package. */
function givesFromPackage(
  doc: Pick<CgraphDocument, 'edges'>,
  file: string,
  { lines }: SetupCall,
): boolean {
  const inside = doc.edges.filter(
    ({ from, at }) =>
      from === `${file}#<module>` && at !== undefined && at[0] >= lines[0] && at[0] <= lines[1],
  );
  const columns = inside.flatMap(({ at }) => (at?.[0] === lines[0] ? [at[1]] : []));
  const start = Math.min(...columns);
  return inside.some(
    ({ to, at }) => to.startsWith('pkg:') && !(at?.[0] === lines[0] && at[1] === start),
  );
}

/**
 * Files whose top-level calls changed in a way the paths do not show. Routes and middleware of the
 * project are told by comparing paths; `app.use(cors())` runs code of a package, and a setting runs
 * none. A new file has no base: all it sets up is in the map.
 */
export function setupChanges(
  root: string,
  doc: Pick<CgraphDocument, 'modules' | 'edges' | 'actions'>,
  base: Pick<CgraphDocument, 'edges'>,
  files: readonly string[],
  before: (file: string) => string | undefined,
  isTraced: (file: string) => boolean,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): SetupChange[] {
  const results: SetupChange[] = [];
  for (const file of [...files].sort()) {
    const adapter = adapterOf(file, languages);
    if (!adapter || !doc.modules.some((module) => module.id === file)) continue;
    const old = before(file);
    if (old === undefined) continue;
    const was = adapter.setup(file, old);
    const is = adapter.setup(file, readFileSync(join(root, file), 'utf8'));
    const gone = missingFrom(is, was);
    const written = missingFrom(was, is);
    const changed = [...gone, ...written];
    const usesPackage =
      gone.some((call) => givesFromPackage(base, file, call)) ||
      written.some((call) => givesFromPackage(doc, file, call));
    if (changed.length === 0 || (isTraced(file) && !usesPackage)) continue;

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
    return `What ${quote(file)} sets up changed in a way the paths do not show, such as a setting or a package's middleware, so check ${listed || 'what depends on it'}.`;
  });
}
