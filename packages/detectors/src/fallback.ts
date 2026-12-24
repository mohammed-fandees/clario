import type { DetectedEntry, EntryDetector } from '@clario/core';
import type { CgraphEdge } from '@clario/schema';

/** `module.exports.parse` is the export named `parse`; the prefix is how CommonJS spells it. */
const exportName = (path: string): string => path.replace(/^(?:module\.)?exports\./, '');

/** `register({ run })` at the top of a file: guessing that `run` is run is not the same as a caller. */
const isGuessAtTopLevel = (edge: CgraphEdge): boolean =>
  edge.confidence === 'guess' && edge.from.endsWith('#<module>');

/** Exported functions and methods nothing else in the project calls: the public API. */
export const fallback: EntryDetector = {
  id: 'fallback',
  appliesTo: () => true,
  detect({ graph, found }) {
    const reached = new Set(
      graph.edges
        .filter((edge) => edge.from !== edge.to && !isGuessAtTopLevel(edge))
        .map((edge) => edge.to),
    );
    const known = new Set(found.flatMap((entry) => [entry.node, ...(entry.before ?? [])]));
    const entries: DetectedEntry[] = [];
    for (const node of graph.nodes) {
      if (!node.exported || (node.kind !== 'function' && node.kind !== 'method')) continue;
      if (reached.has(node.id) || known.has(node.id)) continue;
      entries.push({
        node: node.id,
        name: exportName(node.id.slice(node.id.indexOf('#') + 1)),
        trigger: { kind: 'export', detector: 'fallback' },
      });
    }
    return entries;
  },
};
