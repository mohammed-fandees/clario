import {
  type CgraphAction,
  type CgraphDocument,
  type CgraphNode,
  type CgraphView,
  edgeBehavior,
} from '@clario/schema';

export interface Coverage {
  /** The project's own functions, without the helpers tagged as noise. */
  functions: number;
  /** How many of them are on at least one action's path. */
  reached: number;
  /**
   * How many of those only the exports nothing was found calling lead to. Each is an action for
   * want of a caller, so a call the scan missed makes its function count as reached.
   */
  onlyFromUncalled: number;
  /** Functions a path stops right before, at the depth limit. */
  cut: number;
  /** Calls whose target nobody could tell. */
  unknownCalls: number;
}

const NOT_FUNCTIONS: ReadonlySet<CgraphNode['kind']> = new Set([
  'external',
  'dynamic',
  'module-init',
]);

/** An action only because nothing was found calling its function. */
export const isUncalledExport = (action: Pick<CgraphAction, 'trigger'>): boolean =>
  action.trigger.detector === 'fallback';

/** These functions, and those of the views they lead into. */
function withViews(nodes: readonly string[], views: readonly CgraphView[]): Set<string> {
  const found = new Set(nodes);
  const queue = views.filter((view) => found.has(view.entry));
  const seen = new Set(queue);
  for (const view of queue) {
    for (const id of view.nodes) found.add(id);
    for (const inner of views) {
      if (seen.has(inner) || !found.has(inner.entry)) continue;
      seen.add(inner);
      queue.push(inner);
    }
  }
  return found;
}

/** How much of a project its paths explain, so a map with gaps doesn't pass for a whole one. */
export function coverage(
  doc: Pick<CgraphDocument, 'nodes' | 'edges' | 'actions' | 'views'>,
): Coverage {
  const views = doc.views ?? [];
  const onPath = new Set([...doc.actions, ...views].flatMap((path) => path.nodes));
  const fromKnownStart = withViews(
    doc.actions.filter((action) => !isUncalledExport(action)).flatMap((action) => action.nodes),
    views,
  );
  const functions = doc.nodes.filter(
    (node) => !NOT_FUNCTIONS.has(node.kind) && !node.tags?.includes('utility'),
  );
  const own = new Set(functions.map((node) => node.id));
  const cut = new Set(
    doc.edges.flatMap((edge) =>
      edgeBehavior(edge.kind).follow === 'always' &&
      onPath.has(edge.from) &&
      own.has(edge.to) &&
      !onPath.has(edge.to)
        ? [edge.to]
        : [],
    ),
  );
  const reached = functions.filter((node) => onPath.has(node.id));
  return {
    functions: functions.length,
    reached: reached.length,
    onlyFromUncalled: reached.filter((node) => !fromKnownStart.has(node.id)).length,
    cut: cut.size,
    unknownCalls: doc.edges.filter((edge) => edgeBehavior(edge.kind).lost).length,
  };
}
