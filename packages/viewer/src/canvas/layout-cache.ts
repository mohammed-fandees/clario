import type { CgraphAction } from '@clario/schema';
import type { GraphIndex } from '../data/graph.ts';
import { type GraphLayout, type LayoutInput, layoutGraph } from './layout.ts';
import { actionScope, type Scope } from './scope.ts';

export interface LoadedLayout {
  scope: Scope;
  layout: GraphLayout;
}

const cache = new WeakMap<GraphIndex, Map<string, Promise<LoadedLayout>>>();

/** Lays an action out once per loaded map; stepping through a path never re-runs ELK. A failure is not kept. */
export function loadLayout(
  index: GraphIndex,
  action: CgraphAction,
  run: (input: LayoutInput) => Promise<GraphLayout> = layoutGraph,
): Promise<LoadedLayout> {
  let perMap = cache.get(index);
  if (!perMap) {
    perMap = new Map();
    cache.set(index, perMap);
  }
  let found = perMap.get(action.id);
  if (!found) {
    const scope = actionScope(index, action);
    found = run({
      entry: scope.entry,
      nodes: scope.nodes.map(({ node }) => node),
      edges: scope.edges,
    }).then((layout) => ({ scope, layout }));
    const attempt = found;
    attempt.catch(() => {
      if (perMap.get(action.id) === attempt) perMap.delete(action.id);
    });
    perMap.set(action.id, attempt);
  }
  return found;
}
