import type { DetectedEntry, Plugin } from '@clario/core';
import { type CgraphNode, edgeBehavior } from '@clario/schema';

const NOT_FUNCTIONS: ReadonlySet<CgraphNode['kind']> = new Set([
  'module-init',
  'external',
  'dynamic',
]);

/** Names that say nothing without the folder: `client/main`, `send-notification/index`. */
const BARE_NAMES = new Set(['index', 'main']);

function nameOf(module: string): string {
  const parts = module.replace(/\.[^./]+$/, '').split('/');
  const name = parts.at(-1) ?? module;
  const folder = parts.at(-2);
  return folder && BARE_NAMES.has(name) ? `${folder}/${name}` : name;
}

/**
 * A file that does something when it is loaded and that no other file imports is started from
 * outside: by a page, a bundler, a platform or a person. It is an entry when it leads to functions
 * nothing found so far does, so a project whose framework no plugin knows still has paths.
 */
export const start: Plugin = {
  id: 'start',
  detect({ graph, active = [], found }) {
    const next = new Map<string, string[]>();
    for (const edge of graph.edges) {
      if (edgeBehavior(edge.kind).follow !== 'always') continue;
      const targets = next.get(edge.from);
      if (targets) targets.push(edge.to);
      else next.set(edge.from, [edge.to]);
    }
    const reachedFrom = (starts: readonly string[]): Set<string> => {
      const reached = new Set(starts);
      for (const id of reached) for (const to of next.get(id) ?? []) reached.add(to);
      return reached;
    };

    const known = reachedFrom(
      found.flatMap((entry) => [entry.node, ...(entry.also ?? []), ...(entry.before ?? [])]),
    );
    const functions = new Set(
      graph.nodes.filter((node) => !NOT_FUNCTIONS.has(node.kind)).map((node) => node.id),
    );
    const nodeIds = new Set(graph.nodes.map((node) => node.id));
    const imported = new Set(
      graph.modules.flatMap((module) =>
        module.imports.map((item) => item.from).filter((from) => from !== module.id),
      ),
    );
    return active.flatMap((module): DetectedEntry[] => {
      const node = `${module}#<module>`;
      if (imported.has(module) || !nodeIds.has(node) || known.has(node)) return [];
      const isNew = [...reachedFrom([node])].some((id) => functions.has(id) && !known.has(id));
      if (!isNew) return [];
      return [{ node, name: nameOf(module), trigger: { kind: 'bin', detector: 'start' } }];
    });
  },
};
