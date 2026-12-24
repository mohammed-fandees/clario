import type {
  CgraphAction,
  CgraphEdge,
  CgraphFeature,
  CgraphNode,
  CgraphView,
} from '@clario/schema';
import type { EdgeDraft } from '../adapter.ts';
import { changeEdges, type Graph } from '../graph.ts';
import type { DetectedEntry } from '../plugin.ts';
import { type FeatureRule, GENERIC_DIRS, groupFeatures } from './features.ts';
import { findUtilities, type NoiseOptions } from './noise.ts';
import { indexForSlicing, type SliceOptions, sliceFrom } from './slice.ts';
import { DEFAULT_VIEWS, pickViews, type ViewOptions, viewName, viewsOn } from './views.ts';

const DEFAULT_MAX_DEPTH = 12;

export interface DeriveOptions {
  /** How many calls deep an action's slice goes. */
  maxDepth?: number;
  noise?: NoiseOptions;
  /** How long paths are split into views; `false` tells every path whole. */
  views?: ViewOptions | false;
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
  /** Parts of long paths, each told once however many paths lead into it. */
  views: CgraphView[];
}

/**
 * Turns a linked graph and its detected entries into the summary layer: one action
 * per entry with its ordered steps, the utility tags that keep shared helpers out of
 * those slices, and the features the actions group into.
 */
export function derive({
  graph: linked,
  entries,
  boundaries = [],
  options = {},
}: {
  graph: Graph;
  entries: readonly DetectedEntry[];
  /** Nodes where a long path can be split: a component, a hook. */
  boundaries?: readonly string[];
  options?: DeriveOptions;
}): Derived {
  const known = new Set(linked.nodes.map((node) => node.id));
  for (const entry of entries) {
    for (const id of [entry.node, ...(entry.also ?? []), ...(entry.before ?? [])]) {
      if (!known.has(id)) throw new Error(`entry "${id}" is not a node of the graph`);
    }
  }
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const entryNodes = new Set(entries.flatMap((entry) => [entry.node, ...(entry.also ?? [])]));
  const registered = new Set([...entryNodes, ...entries.flatMap((entry) => entry.before ?? [])]);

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
  const common: SliceOptions = {
    maxDepth,
    hidden: utilities,
    entries: registered,
    starts: entryNodes,
  };
  const sizes = { ...DEFAULT_VIEWS, ...(options.views || {}) };
  const sliceAt = (node: string, stops: ReadonlySet<string>) =>
    sliceFrom(index, node, { ...common, stops });
  const candidates =
    options.views === false
      ? []
      : boundaries.filter((id) => known.has(id) && !registered.has(id) && !utilities.has(id));
  const picked = pickViews(candidates, sliceAt, sizes.minSteps);
  const drafts = entries.map((entry, i) => {
    const before = befores[i] as string[];
    const whole = sliceFrom(index, entry.node, { ...common, before });
    const slice =
      whole.steps.length > sizes.splitOver
        ? sliceFrom(index, entry.node, { ...common, before, stops: picked })
        : whole;
    // The path is told once, from the first; what the others run is on the action all the same.
    const others = (entry.also ?? []).flatMap((id) => [
      ...sliceAt(id, whole === slice ? new Set() : picked).nodes,
    ]);
    const nodes =
      others.length > 0 ? [...new Set([...slice.nodes, ...others])].sort() : slice.nodes;
    return { entry, slice: { ...slice, nodes }, isSplit: slice !== whole };
  });
  const parts = [
    ...viewsOn(
      drafts.filter((draft) => draft.isSplit).map((draft) => draft.slice),
      picked,
      sliceAt,
    ),
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  const viewNames = parts.map(([node]) => viewName(index.kinds.get(node) as CgraphNode));
  const viewIds = uniqueIds(viewNames.map((name) => `view:${name}`));
  const views = parts
    .map(
      ([entry, { nodes, steps }], i): CgraphView => ({
        id: viewIds[i] as string,
        name: viewNames[i] as string,
        entry,
        nodes,
        steps,
      }),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const names = distinctNames(
    entries.map(({ name, node }) => ({
      name,
      module: (index.kinds.get(node) as CgraphNode).module,
    })),
  );
  const ids = uniqueIds(names.map((name) => `act:${name}`));
  const infos = drafts.map(({ entry }, i) => ({
    id: ids[i] as string,
    name: names[i] as string,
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
        name: info.name,
        feature: featureOf.get(info.id) as string,
        trigger: entry.trigger,
        entry: entry.node,
        ...(entry.also ? { also: [...entry.also].sort() } : {}),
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
  return { nodes, edges: graph.edges, actions, features, views };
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

/**
 * `/login` of three apps is `/login (admin)`, `/login (business)`…: a name used more than once
 * says the first folder of its file that tells most of them apart, or the file.
 */
function distinctNames(items: readonly { name: string; module: string }[]): string[] {
  const byName = new Map<string, string[][]>();
  const partsOf = (module: string) => module.replace(/\.[^./]+$/, '').split('/');
  for (const { name, module } of items) {
    byName.set(name, [...(byName.get(name) ?? []), partsOf(module)]);
  }
  const placeOf = new Map<string, number>();
  for (const [name, paths] of byName) {
    let best = 1;
    for (let at = 0; at < Math.max(...paths.map((parts) => parts.length)); at++) {
      const seen = new Set(paths.map((parts) => parts[at]));
      const different = seen.size;
      if (different <= best || [...seen].some((part) => GENERIC_DIRS.has(part ?? ''))) continue;
      best = different;
      placeOf.set(name, at);
    }
  }
  return items.map(({ name, module }) => {
    const at = placeOf.get(name);
    if (at === undefined) return name;
    const parts = partsOf(module);
    const place = parts[at] ?? parts.at(-1);
    // An action named after its file: the file says nothing more, its whole path does.
    return `${name} (${place === name ? parts.join('/') : place})`;
  });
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
