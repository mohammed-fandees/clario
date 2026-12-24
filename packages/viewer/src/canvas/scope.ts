import { type CgraphAction, type CgraphEdge, type CgraphNode, edgeBehavior } from '@clario/schema';
import { chainOnPath, startOf } from '../data/chain.ts';
import {
  allOf,
  callsOnPath,
  isCallShown,
  type Open,
  smallerCalls,
  visibleNodes,
} from '../data/folding.ts';
import type { GraphIndex } from '../data/graph.ts';
import { pathSteps } from '../data/steps.ts';

/** Which repeated calls share an arrow: only those that follow each other on the path, or all of them. */
export type ArrowMerge = 'runs' | 'all';

export interface ScopeNode {
  node: CgraphNode;
  /** On the action's path. Everything else is context and is drawn dimmed. */
  inAction: boolean;
  /** Tagged as a utility: Clario leaves it out of paths. */
  noise: boolean;
  /** How many functions it calls on the path. */
  callees: number;
  /** Whether those calls are drawn. */
  open: boolean;
  /** How many of them are kept back until asked for, because it calls a great many. */
  smaller: number;
}

export interface Scope {
  /** Where the path begins: the leftmost node. */
  start: string;
  nodes: ScopeNode[];
  /** One arrow per pair of functions and kind of call: the head call of each group. */
  edges: CgraphEdge[];
  /** The calls behind each arrow, by the arrow's edge id. */
  calls: ReadonlyMap<string, readonly string[]>;
  /** The arrow every call is drawn as, by the call's edge id. */
  arrowOf: ReadonlyMap<string, string>;
}

const STRENGTH: Record<CgraphEdge['confidence'], number> = {
  certain: 3,
  likely: 2,
  guess: 1,
  unknown: 0,
};

/** The call an arrow is drawn as: one on the path, else the most certain, else the first. */
function headOf(group: readonly CgraphEdge[], onPath: ReadonlySet<string>): CgraphEdge {
  const pool = group.some((edge) => onPath.has(edge.id))
    ? group.filter((edge) => onPath.has(edge.id))
    : group;
  return pool.reduce((best, edge) =>
    STRENGTH[edge.confidence] > STRENGTH[best.confidence] ? edge : best,
  );
}

/** A handler or a middleware is drawn on the paths it runs on, not beside the code that registers it. */
const registers = (index: GraphIndex, edge: CgraphEdge): boolean =>
  edgeBehavior(edge.kind).registers === true && index.registered.has(edge.to);

/**
 * What the canvas draws for an action: its path, plus whatever the path nodes
 * call that the steps left out (one hop), so noise and unresolved calls show up dimmed.
 * Calls into the same function, handlers registered for other actions and edges that only pass a function along are not drawn.
 * Repeated calls share one arrow, with the calls kept in `calls`: by default the ones that
 * follow each other on the path, with `all` every call between the same two functions.
 */
export function actionScope(
  index: GraphIndex,
  action: CgraphAction,
  merge: ArrowMerge = 'runs',
  open?: Open,
): Scope {
  const onPath = open ? visibleNodes(index, action, open) : new Set(action.nodes);
  const isOpen = (id: string) => open?.has(id) ?? true;
  const byCaller = callsOnPath(index, action);
  const stepEdges = new Set(action.steps.map((step) => step.edge));

  const kept = smallerCalls(index, action);
  const isDrawn = (edge: CgraphEdge): boolean => {
    const { follow, chains } = edgeBehavior(edge.kind);
    if (follow === 'never' || !(chains || isOpen(edge.from))) return false;
    if (open && kept.has(edge.from) && !chains) {
      // Beside the calls kept back, what the path left out is kept back too.
      const isOnPath = stepEdges.has(edge.id) || open.has(allOf(edge.from));
      if (!isOnPath || !isCallShown(index, action, open, edge)) return false;
    }
    // What a view calls is drawn inside it.
    if (
      index.viewsByEntry.has(edge.from) &&
      edge.from !== action.entry &&
      !byCaller.has(edge.from)
    ) {
      return false;
    }
    // A middleware hands over to every route behind it; only this action's is on the path.
    return follow === 'always' || stepEdges.has(edge.id);
  };

  const found = index.document.edges.filter(
    (edge) =>
      isDrawn(edge) &&
      !registers(index, edge) &&
      edge.from !== edge.to &&
      onPath.has(edge.from) &&
      index.nodesById.has(edge.to),
  );

  const runHead = new Map<string, string>();
  if (merge === 'runs') {
    for (const step of pathSteps(index, action, open)) {
      if (step.count > 1) for (const call of step.edges) runHead.set(call.id, step.edge.id);
    }
  }
  const groupOf = (edge: CgraphEdge): string =>
    merge === 'all'
      ? JSON.stringify([edge.from, edge.to, edge.kind])
      : (runHead.get(edge.id) ?? edge.id);

  const members = new Map<string, CgraphEdge[]>();
  for (const edge of found) {
    const key = groupOf(edge);
    const group = members.get(key);
    if (group) group.push(edge);
    else members.set(key, [edge]);
  }

  const calls = new Map<string, string[]>();
  const arrowOf = new Map<string, string>();
  const edges: CgraphEdge[] = [];
  for (const group of members.values()) {
    const head = headOf(group, stepEdges);
    edges.push(head);
    calls.set(
      head.id,
      group.map((edge) => edge.id),
    );
    for (const edge of group) arrowOf.set(edge.id, head.id);
  }

  const order = [...chainOnPath(index, action), ...edges.map((edge) => edge.to), ...onPath];
  const ids = [...new Set(order)];

  const nodes = ids.flatMap((id) => {
    const node = index.nodesById.get(id);
    if (!node) return [];
    const inAction = onPath.has(id);
    const targets = inAction ? (byCaller.get(id) ?? []).map((edge) => edge.to) : [];
    return [
      {
        node,
        inAction,
        noise: node.tags?.includes('utility') ?? false,
        callees: new Set(targets).size,
        open: isOpen(id),
        smaller: inAction && isOpen(id) ? (kept.get(id)?.size ?? 0) : 0,
      },
    ];
  });

  return { start: startOf(index, action), nodes, edges, calls, arrowOf };
}
