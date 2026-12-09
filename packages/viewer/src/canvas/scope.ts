import type { CgraphAction, CgraphEdge, CgraphNode } from '@clario/schema';
import type { GraphIndex } from '../data/graph.ts';

export interface ScopeNode {
  node: CgraphNode;
  /** On the action's path. Everything else is context and is drawn dimmed. */
  inAction: boolean;
  /** Tagged as a utility: Clario leaves it out of paths. */
  noise: boolean;
}

export interface Scope {
  entry: string;
  nodes: ScopeNode[];
  edges: CgraphEdge[];
}

/**
 * What the canvas draws for an action: its path, plus whatever the path nodes
 * call that the steps left out (one hop), so noise and unresolved calls show up dimmed.
 * Calls into the same function and edges that only pass a function along are not drawn.
 */
export function actionScope(index: GraphIndex, action: CgraphAction): Scope {
  const onPath = new Set(action.nodes);

  const edges = index.document.edges.filter(
    (edge) =>
      edge.kind !== 'passes' &&
      edge.from !== edge.to &&
      onPath.has(edge.from) &&
      index.nodesById.has(edge.to),
  );

  const order = [action.entry, ...edges.map((edge) => edge.to), ...action.nodes];
  const ids = [...new Set(order)];

  const nodes = ids.flatMap((id) => {
    const node = index.nodesById.get(id);
    if (!node) return [];
    return [{ node, inAction: onPath.has(id), noise: node.tags?.includes('utility') ?? false }];
  });

  return { entry: action.entry, nodes, edges };
}
