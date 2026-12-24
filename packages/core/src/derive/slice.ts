import { type CgraphAction, type CgraphEdge, type CgraphNode, edgeBehavior } from '@clario/schema';
import type { Graph } from '../graph.ts';

const LEAF_KINDS: ReadonlySet<CgraphNode['kind']> = new Set(['external', 'dynamic']);

export interface SliceOptions {
  maxDepth: number;
  /** Nodes the slice must not enter (utilities). The entry is never hidden. */
  hidden?: ReadonlySet<string>;
  /** Nodes that start an action. Handing one over to be run later is not a step of this path. */
  entries?: ReadonlySet<string>;
  /** Nodes the path stops at: they are on it, and what they run is told elsewhere. */
  stops?: ReadonlySet<string>;
  /** Nodes with an action of their own. In `before`, what they call is left to that action. */
  starts?: ReadonlySet<string>;
  /** Functions that run before the entry, in order, each handing over with a `next` edge. */
  before?: readonly string[];
}

export interface Slice {
  nodes: string[];
  steps: CgraphAction['steps'];
}

/** Edges without a call site (rare) come first; ids keep ties stable. */
/** At one place a function is called, runs what it was given, and settles, in that order. */
const turnOf = ({ kind }: CgraphEdge): number => {
  const { plain, settles } = edgeBehavior(kind);
  return plain ? 0 : settles ? 2 : 1;
};

const byCallSite = (a: CgraphEdge, b: CgraphEdge): number =>
  (a.at?.[0] ?? 0) - (b.at?.[0] ?? 0) ||
  (a.at?.[1] ?? 0) - (b.at?.[1] ?? 0) ||
  turnOf(a) - turnOf(b) ||
  (a.to < b.to ? -1 : a.to > b.to ? 1 : 0);

/** `app.post('/login', handler)`: the handler runs in its own action, not in the one that sets it up. */
export const registersEntry = (edge: CgraphEdge, isEntry: (id: string) => boolean): boolean =>
  edgeBehavior(edge.kind).registers === true && isEntry(edge.to);

/** Everything code registers for others to run: what starts an action, and what a `next` edge joins. */
export const registeredNodes = (
  edges: readonly CgraphEdge[],
  entries: Iterable<string>,
): Set<string> =>
  new Set([
    ...entries,
    ...edges.flatMap((edge) => (edgeBehavior(edge.kind).chains ? [edge.from, edge.to] : [])),
  ]);

/** Followed edges by source node, in call-site order. */
export function outgoing(graph: Graph): Map<string, CgraphEdge[]> {
  const byFrom = new Map<string, CgraphEdge[]>();
  for (const edge of graph.edges) {
    if (edgeBehavior(edge.kind).follow !== 'always') continue;
    const list = byFrom.get(edge.from);
    if (list) list.push(edge);
    else byFrom.set(edge.from, [edge]);
  }
  for (const list of byFrom.values()) list.sort(byCallSite);
  return byFrom;
}

/** What every slice of one graph needs, built once: a scan slices the same graph per action. */
export interface SliceIndex {
  graph: Graph;
  out: Map<string, CgraphEdge[]>;
  kinds: Map<string, CgraphNode>;
  edgesById: Map<string, CgraphEdge>;
  /** `next` edges by source, then target. */
  handovers: Map<string, Map<string, CgraphEdge>>;
}

export function indexForSlicing(graph: Graph): SliceIndex {
  const handovers: SliceIndex['handovers'] = new Map();
  for (const edge of graph.edges) {
    if (!edgeBehavior(edge.kind).chains) continue;
    const from = handovers.get(edge.from) ?? new Map<string, CgraphEdge>();
    handovers.set(edge.from, from.set(edge.to, edge));
  }
  return {
    handovers,
    graph,
    out: outgoing(graph),
    kinds: new Map(graph.nodes.map((node) => [node.id, node])),
    edgesById: new Map(graph.edges.map((edge) => [edge.id, edge])),
  };
}

/**
 * Everything one entry point runs. Depth is the shortest distance from the entry,
 * so the depth limit cuts the same nodes however the walk happens to reach them.
 * Steps list the edges in execution order: depth-first by call site, except that a
 * call to an async function nobody awaits runs its body after the caller's remaining
 * calls, because the caller doesn't wait for it. Functions in `before` come first, one after the
 * other; what each later one calls sits one level under the step that hands over to it.
 */
export function sliceFrom(source: Graph | SliceIndex, entry: string, options: SliceOptions): Slice {
  const { out, kinds, edgesById, handovers } =
    'edgesById' in source ? source : indexForSlicing(source);
  const hidden = options.hidden ?? new Set<string>();
  const chain = [...(options.before ?? []), entry];
  const isEntry = (id: string) => options.entries?.has(id) ?? false;
  const isLeaf = (id: string) =>
    LEAF_KINDS.has(kinds.get(id)?.kind as CgraphNode['kind']) ||
    (id !== entry && (options.stops?.has(id) ?? false));
  const edgesOf = (id: string) =>
    (isLeaf(id) ? [] : (out.get(id) ?? [])).filter(
      (edge) => (!hidden.has(edge.to) || edge.to === entry) && !registersEntry(edge, isEntry),
    );

  const depthOf = new Map(chain.map((id) => [id, 0]));
  for (let frontier = chain; frontier.length > 0; ) {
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
  const walk = (from: string, base: number): void => {
    expanded.add(from);
    const depth = depthOf.get(from) as number;
    const deferred: string[] = [];
    for (const edge of edgesOf(from)) {
      if (depth >= options.maxDepth || taken.has(edge.id)) continue;
      taken.add(edge.id);
      steps.push({ edge: edge.id, depth: base + depth + 1 });
      if (expanded.has(edge.to) || isLeaf(edge.to)) continue;
      expanded.add(edge.to);
      if (!edge.await && kinds.get(edge.to)?.async) deferred.push(edge.to);
      else walk(edge.to, base);
    }
    for (const target of deferred) walk(target, base);
  };
  for (const [i, id] of chain.entries()) {
    const previous = chain[i - 1];
    const handover = previous === undefined ? undefined : handovers.get(previous)?.get(id);
    if (handover) steps.push({ edge: handover.id, depth: 1 });
    // One with an action of its own, as a layout has, is not told again on every path behind it.
    if (id !== entry && options.starts?.has(id)) continue;
    if (!expanded.has(id)) walk(id, i === 0 ? 0 : 1);
  }

  const reached = new Set(chain);
  for (const step of steps) reached.add((edgesById.get(step.edge) as CgraphEdge).to);
  return { nodes: [...reached].sort(), steps };
}
