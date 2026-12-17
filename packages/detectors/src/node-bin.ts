import type { DetectedEntry, EntryDetector, Graph } from '@clario/core';

/**
 * The first `<module>` node a file leads to: its own, else the one in the project files it imports,
 * nearest first. A bin that only does `import './server.js'` starts where that file does.
 */
function startOf(file: string, graph: Graph, nodeIds: ReadonlySet<string>): string | undefined {
  const imports = new Map(
    graph.modules.map((module) => [module.id, module.imports.map((link) => link.from)]),
  );
  const seen = new Set([file]);
  for (let level = [file]; level.length > 0; ) {
    const next: string[] = [];
    for (const current of level) {
      const node = `${current}#<module>`;
      if (nodeIds.has(node)) return node;
      for (const from of imports.get(current) ?? []) {
        if (seen.has(from) || !imports.has(from)) continue;
        seen.add(from);
        next.push(from);
      }
    }
    level = next;
  }
  return undefined;
}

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
      const node = startOf(file.replace(/^\.\//, ''), graph, nodeIds);
      if (!node) continue;
      entries.push({
        node,
        name: command,
        trigger: { kind: 'bin', detector: 'node-bin', command },
      });
    }
    return entries;
  },
};
