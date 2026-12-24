import { type CgraphDocument, type CgraphNode, edgeBehavior } from '@clario/schema';

export interface Coverage {
  /** The project's own functions, without the helpers tagged as noise. */
  functions: number;
  /** How many of them are on at least one action's path. */
  reached: number;
  /** Calls whose target nobody could tell. */
  unknownCalls: number;
}

const NOT_FUNCTIONS: ReadonlySet<CgraphNode['kind']> = new Set([
  'external',
  'dynamic',
  'module-init',
]);

/** How much of a project its paths explain, so a map with gaps doesn't pass for a whole one. */
export function coverage(
  doc: Pick<CgraphDocument, 'nodes' | 'edges' | 'actions' | 'views'>,
): Coverage {
  const onPath = new Set([...doc.actions, ...(doc.views ?? [])].flatMap((path) => path.nodes));
  const functions = doc.nodes.filter(
    (node) => !NOT_FUNCTIONS.has(node.kind) && !node.tags?.includes('utility'),
  );
  return {
    functions: functions.length,
    reached: functions.filter((node) => onPath.has(node.id)).length,
    unknownCalls: doc.edges.filter((edge) => edgeBehavior(edge.kind).lost).length,
  };
}
