import type { CgraphAction, CgraphEdge, CgraphFeature, CgraphNode } from '@clario/schema';
import type { EdgeDraft } from '../adapter.ts';
import { changeEdges, type Graph } from '../graph.ts';
import type { DetectedEntry } from '../plugin.ts';
import { type FeatureRule, groupFeatures } from './features.ts';
import { findUtilities, type NoiseOptions } from './noise.ts';
import { indexForSlicing, sliceFrom } from './slice.ts';

const DEFAULT_MAX_DEPTH = 12;

export interface DeriveOptions {
  /** How many calls deep an action's slice goes. */
  maxDepth?: number;
  noise?: NoiseOptions;
  /** Config overrides for feature grouping; they win over anything inferred. */
  features?: readonly FeatureRule[];
}

export interface Derived {
  /** The graph's nodes, with `entry` and `utility` tags added. */
  nodes: CgraphNode[];
  /** The graph's edges, with a `next` edge wherever a middleware hands over on some action's path. */
  edges: CgraphEdge[];
  actions: CgraphAction[];
  features: CgraphFeature[];
}

/**
 * Turns a linked graph and its detected entries into the summary layer: one action
 * per entry with its ordered steps, the utility tags that keep shared helpers out of
 * those slices, and the features the actions group into.
 */
export function derive({
  graph: linked,
  entries,
  options = {},
}: {
  graph: Graph;
  entries: readonly DetectedEntry[];
  options?: DeriveOptions;
}): Derived {
  const known = new Set(linked.nodes.map((node) => node.id));
  for (const entry of entries) {
    for (const id of [entry.node, ...(entry.before ?? [])]) {
      if (!known.has(id)) throw new Error(`entry "${id}" is not a node of the graph`);
    }
  }
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const entryNodes = new Set(entries.map((entry) => entry.node));
  const registered = new Set(entries.flatMap((entry) => [entry.node, ...(entry.before ?? [])]));

  // Noise is judged on full slices: a helper can't hide itself by being cut off.
  const linkedIndex = indexForSlicing(linked);
  const full = entries.map(({ node, before = [] }) => ({
    entry: node,
    before,
    nodes: sliceFrom(linkedIndex, node, {
      maxDepth,
      entries: registered,
      starts: entryNodes,
      before,
    }).nodes,
  }));
  const utilities = findUtilities(linked, full, options.noise);

  const befores = full.map(({ before }) => before.filter((id) => !utilities.has(id)));
  const graph = changeEdges(linked, handovers(entries, befores));
  const index = indexForSlicing(graph);
  const drafts = entries.map((entry, i) => ({
    entry,
    slice: sliceFrom(index, entry.node, {
      maxDepth,
      hidden: utilities,
      entries: registered,
      starts: entryNodes,
      before: befores[i] as string[],
    }),
  }));
  const ids = uniqueIds(drafts.map(({ entry }) => `act:${entry.name}`));
  const infos = drafts.map(({ entry }, i) => ({
    id: ids[i] as string,
    name: entry.name,
    trigger: entry.trigger,
    module: (index.kinds.get(entry.node) as CgraphNode).module,
  }));

  const features = groupFeatures(infos, options.features);
  const featureOf = new Map(features.flatMap((f) => f.actions.map((id) => [id, f.id] as const)));
  const actions = drafts
    .map(({ entry, slice }, i): CgraphAction => {
      const info = infos[i] as (typeof infos)[number];
      return {
        id: info.id,
        name: entry.name,
        feature: featureOf.get(info.id) as string,
        trigger: entry.trigger,
        entry: entry.node,
        nodes: slice.nodes,
        steps: slice.steps,
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const nodes = graph.nodes.map((node) => {
    const added = [
      ...(entryNodes.has(node.id) ? ['entry'] : []),
      ...(utilities.has(node.id) ? ['utility'] : []),
    ];
    if (added.length === 0) return node;
    const tags = [...new Set([...(node.tags ?? []), ...added])].sort();
    return { ...node, tags } as CgraphNode;
  });
  return { nodes, edges: graph.edges, actions, features };
}

/** One `next` edge per pair of functions that follow each other in front of some entry. */
function handovers(
  entries: readonly DetectedEntry[],
  befores: readonly (readonly string[])[],
): EdgeDraft[] {
  const pairs = new Map<string, EdgeDraft>();
  for (const [i, { node }] of entries.entries()) {
    const chain = [...(befores[i] ?? []), node];
    for (const [at, to] of chain.slice(1).entries()) {
      const from = chain[at] as string;
      pairs.set(JSON.stringify([from, to]), { from, to, kind: 'next', confidence: 'likely' });
    }
  }
  return [...pairs.values()];
}

/** The second action called `list` becomes `act:list~2`, matching how node ids treat repeats. */
function uniqueIds(ids: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return ids.map((id) => {
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    return count === 1 ? id : `${id}~${count}`;
  });
}
