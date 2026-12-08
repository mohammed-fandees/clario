import type { DetectedEntry, EntryDetector } from '@clario/core';

/** Each `bin` in package.json starts at the top level of its file. */
export const nodeBin: EntryDetector = {
  id: 'node-bin',
  appliesTo: (packageJson) => packageJson?.bin !== undefined,
  detect({ graph, packageJson }) {
    const bin = packageJson?.bin;
    if (bin === undefined) return [];
    const commands =
      typeof bin === 'string'
        ? { [(packageJson?.name ?? 'bin').replace(/^@[^/]+\//, '')]: bin }
        : bin;
    const nodeIds = new Set(graph.nodes.map((node) => node.id));
    const entries: DetectedEntry[] = [];
    for (const [command, file] of Object.entries(commands)) {
      const node = `${file.replace(/^\.\//, '')}#<module>`;
      if (!nodeIds.has(node)) continue;
      entries.push({
        node,
        name: command,
        trigger: { kind: 'bin', detector: 'node-bin', command },
      });
    }
    return entries;
  },
};
