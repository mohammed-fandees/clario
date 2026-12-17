import type { DetectedEntry, EntryDetector } from '@clario/core';

/** A script is named after its file: `scripts/migrate.mjs` is `migrate`. */
const commandOf = (module: string): string =>
  (module.split('/').pop() ?? module).replace(/\.[^.]+$/, '');

/** Files that are programs by their own account (a shebang or a main-module check) start at their top level. */
export const script: EntryDetector = {
  id: 'script',
  appliesTo: () => true,
  detect({ graph, programs = [], found }) {
    const nodeIds = new Set(graph.nodes.map((node) => node.id));
    const known = new Set(found.map((entry) => entry.node));
    const entries: DetectedEntry[] = [];
    for (const module of programs) {
      const node = `${module}#<module>`;
      if (!nodeIds.has(node) || known.has(node)) continue;
      const command = commandOf(module);
      entries.push({ node, name: command, trigger: { kind: 'bin', detector: 'script', command } });
    }
    return entries;
  },
};
