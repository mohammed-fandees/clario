import type { CgraphAction, CgraphFeature, CgraphNode } from '@clario/schema';
import type { DetectedEntry } from '../detector.ts';
import type { Graph } from '../graph.ts';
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
  actions: CgraphAction[];
  features: CgraphFeature[];
}

/**
 * Turns a linked graph and its detected entries into the summary layer: one action
 * per entry with its ordered steps, the utility tags that keep shared helpers out of
 * those slices, and the features the actions group into.
 */
export function derive({
  graph,
  entries,
  options = {},
}: {
  graph: Graph;
  entries: readonly DetectedEntry[];
  options?: DeriveOptions;
}): Derived {
  const known = new Set(graph.nodes.map((node) => node.id));
  for (const entry of entries) {
    if (!known.has(entry.node)) throw new Error(`entry "${entry.node}" is not a node of the graph`);
  }
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const index = indexForSlicing(graph);
  const entryNodes = new Set(entries.map((entry) => entry.node));

  // Noise is judged on full slices: a helper can't hide itself by being cut off.
  const full = entries.map((entry) => ({
    entry: entry.node,
    nodes: sliceFrom(index, entry.node, { maxDepth, entries: entryNodes }).nodes,
  }));
  const utilities = findUtilities(graph, full, options.noise);

  const drafts = entries.map((entry) => ({
    entry,
    slice: sliceFrom(index, entry.node, { maxDepth, hidden: utilities, entries: entryNodes }),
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
  return { nodes, actions, features };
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
