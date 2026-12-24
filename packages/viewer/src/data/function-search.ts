import type { CgraphNode } from '@clario/schema';
import { qualifiedName } from '../canvas/labels.ts';
import type { GraphIndex } from './graph.ts';

export interface FoundFunction {
  id: string;
  name: string;
  file: string;
  /** What runs it: `3 actions`, `noise` or `no known action`. */
  reach: string;
}

interface Entry {
  node: CgraphNode;
  name: string;
  /** Lower-case, once per map: a big project has thousands and this runs on every key. */
  own: string;
  full: string;
  file: string;
}

const MIN_QUERY = 2;
const SKIPPED: ReadonlySet<CgraphNode['kind']> = new Set(['external', 'dynamic', 'module-init']);
const UNNAMED = /\$\d+(?:~\d+)?$/;

const cache = new WeakMap<GraphIndex, Entry[]>();

function entriesOf(index: GraphIndex): Entry[] {
  const known = cache.get(index);
  if (known) return known;
  const entries = index.document.nodes
    .filter((node) => !SKIPPED.has(node.kind) && !UNNAMED.test(node.name))
    .map((node) => {
      const name = qualifiedName(node);
      return {
        node,
        name,
        own: node.name.toLowerCase(),
        full: name.toLowerCase(),
        file: node.module.toLowerCase(),
      };
    });
  cache.set(index, entries);
  return entries;
}

/** Lower is better; undefined is no match. */
function rank({ own, full, file }: Entry, needle: string): number | undefined {
  if (own === needle || full === needle) return 0;
  if (own.startsWith(needle)) return 1;
  if (full.startsWith(needle)) return 2;
  if (full.includes(needle)) return 3;
  return file.includes(needle) ? 4 : undefined;
}

function reachOf(index: GraphIndex, node: CgraphNode): string {
  const count = index.actionsByNode.get(node.id)?.length ?? 0;
  if (count > 0) return `${count} ${count === 1 ? 'action' : 'actions'}`;
  return node.tags?.includes('utility') ? 'noise' : 'no known action';
}

/** The project's own functions whose name, class or file matches, best match first. */
export function searchFunctions(
  index: GraphIndex,
  query: string,
  limit = 20,
): { items: FoundFunction[]; total: number } {
  const needle = query.trim().toLowerCase();
  if (needle.length < MIN_QUERY) return { items: [], total: 0 };
  const matches = entriesOf(index).flatMap((entry) => {
    const score = rank(entry, needle);
    return score === undefined ? [] : [{ entry, score }];
  });
  // Shorter names are closer to what was typed; ids keep the rest in a stable order.
  matches.sort(
    (a, b) =>
      a.score - b.score ||
      a.entry.name.length - b.entry.name.length ||
      (a.entry.node.id < b.entry.node.id ? -1 : 1),
  );
  return {
    items: matches.slice(0, limit).map(({ entry: { node, name } }) => ({
      id: node.id,
      name,
      file: node.module,
      reach: reachOf(index, node),
    })),
    total: matches.length,
  };
}
