import type { CgraphAction } from '@clario/schema';
import type { GraphIndex } from '../data/graph.ts';
import { type GraphLayout, type LayoutInput, layoutGraph } from './layout.ts';
import { type ArrowMerge, actionScope, type Scope } from './scope.ts';

export interface LoadedLayout {
  scope: Scope;
  layout: GraphLayout;
}

const cache = new WeakMap<GraphIndex, Map<string, Promise<LoadedLayout>>>();

/** Lays an action out once per loaded map; stepping through a path never re-runs ELK. A failure is not kept. */
export function loadLayout(
  index: GraphIndex,
  action: CgraphAction,
  merge: ArrowMerge = 'runs',
  run: (input: LayoutInput) => Promise<GraphLayout> = layoutGraph,
): Promise<LoadedLayout> {
  let perMap = cache.get(index);
  if (!perMap) {
    perMap = new Map();
    cache.set(index, perMap);
  }
  const slot = `${action.id}|${merge}`;
  let found = perMap.get(slot);
  if (!found) {
    const scope = actionScope(index, action, merge);
    found = run({
      entry: scope.entry,
      nodes: scope.nodes.map(({ node }) => node),
      edges: scope.edges,
    }).then((layout) => ({ scope, layout }));
    const attempt = found;
    attempt.catch(() => {
      if (perMap.get(slot) === attempt) perMap.delete(slot);
    });
    perMap.set(slot, attempt);
  }
  return found;
}
