import type { DetectedEntry, EntryDetector } from '@clario/core';

/** Exported functions and methods nothing else in the project calls: the public API. */
export const fallback: EntryDetector = {
  id: 'fallback',
  appliesTo: () => true,
  detect({ graph, found }) {
    const reached = new Set(
      graph.edges.filter((edge) => edge.from !== edge.to).map((edge) => edge.to),
    );
    const known = new Set(found.map((entry) => entry.node));
    const entries: DetectedEntry[] = [];
    for (const node of graph.nodes) {
      if (!node.exported || (node.kind !== 'function' && node.kind !== 'method')) continue;
      if (reached.has(node.id) || known.has(node.id)) continue;
      entries.push({
        node: node.id,
        name: node.id.slice(node.id.indexOf('#') + 1),
        trigger: { kind: 'export', detector: 'fallback' },
      });
    }
    return entries;
  },
};
