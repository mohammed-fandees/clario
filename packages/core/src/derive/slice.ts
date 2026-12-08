import type { CgraphAction, CgraphEdge, CgraphNode } from '@clario/schema';
import type { Graph } from '../graph.ts';

/**
 * Edges along which execution moves. `passes` only hands a function over; the
 * `invokes` edge from the function that runs it is what carries the step.
 */
export const FOLLOWED_EDGE_KINDS: ReadonlySet<CgraphEdge['kind']> = new Set([
  'call',
  'new',
  'invokes',
  'then',
  'event',
  'dynamic',
]);

const LEAF_KINDS: ReadonlySet<CgraphNode['kind']> = new Set(['external', 'dynamic']);

export interface SliceOptions {
  maxDepth: number;
  /** Nodes the slice must not enter (utilities). The entry is never hidden. */
  hidden?: ReadonlySet<string>;
}

export interface Slice {
  nodes: string[];
  steps: CgraphAction['steps'];
}

/** Edges without a call site (rare) come first; ids keep ties stable. */
const byCallSite = (a: CgraphEdge, b: CgraphEdge): number =>
  (a.at?.[0] ?? 0) - (b.at?.[0] ?? 0) ||
  (a.at?.[1] ?? 0) - (b.at?.[1] ?? 0) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Followed edges by source node, in call-site order. */
export function outgoing(graph: Graph): Map<string, CgraphEdge[]> {
  const byFrom = new Map<string, CgraphEdge[]>();
  for (const edge of graph.edges) {
    if (!FOLLOWED_EDGE_KINDS.has(edge.kind)) continue;
    const list = byFrom.get(edge.from);
    if (list) list.push(edge);
    else byFrom.set(edge.from, [edge]);
  }
  for (const list of byFrom.values()) list.sort(byCallSite);
  return byFrom;
}

/**
 * Everything one entry point runs. Depth is the shortest distance from the entry,
 * so the depth limit cuts the same nodes however the walk happens to reach them.
 * Steps list the edges in execution order: depth-first by call site, except that a
 * call to an async function nobody awaits runs its body after the caller's remaining
 * calls, because the caller doesn't wait for it.
 */
export function sliceFrom(graph: Graph, entry: string, options: SliceOptions): Slice {
  const out = outgoing(graph);
  const kinds = new Map(graph.nodes.map((node) => [node.id, node]));
  const hidden = options.hidden ?? new Set<string>();
  const isLeaf = (id: string) => LEAF_KINDS.has(kinds.get(id)?.kind as CgraphNode['kind']);
  const edgesOf = (id: string) =>
    (isLeaf(id) ? [] : (out.get(id) ?? [])).filter(
      (edge) => !hidden.has(edge.to) || edge.to === entry,
    );

  const depthOf = new Map([[entry, 0]]);
  for (let frontier = [entry]; frontier.length > 0; ) {
    const next: string[] = [];
    for (const from of frontier) {
      const depth = depthOf.get(from) as number;
      if (depth >= options.maxDepth) continue;
      for (const edge of edgesOf(from)) {
        if (depthOf.has(edge.to)) continue;
        depthOf.set(edge.to, depth + 1);
        next.push(edge.to);
      }
    }
    frontier = next;
  }

  const steps: CgraphAction['steps'] = [];
  const taken = new Set<string>();
  const expanded = new Set<string>();
  const walk = (from: string): void => {
    expanded.add(from);
    const depth = depthOf.get(from) as number;
    const deferred: string[] = [];
    for (const edge of edgesOf(from)) {
      if (depth >= options.maxDepth || taken.has(edge.id)) continue;
      taken.add(edge.id);
      steps.push({ edge: edge.id, depth: depth + 1 });
      if (expanded.has(edge.to) || isLeaf(edge.to)) continue;
      expanded.add(edge.to);
      if (!edge.await && kinds.get(edge.to)?.async) deferred.push(edge.to);
      else walk(edge.to);
    }
    for (const target of deferred) walk(target);
  };
  walk(entry);

  const reached = new Set([entry]);
  const byId = new Map(graph.edges.map((edge) => [edge.id, edge]));
  for (const step of steps) reached.add((byId.get(step.edge) as CgraphEdge).to);
  return { nodes: [...reached].sort(), steps };
}
