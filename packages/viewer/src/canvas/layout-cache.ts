import type { CgraphAction } from '@clario/schema';
import type { Open } from '../data/folding.ts';
import type { GraphIndex } from '../data/graph.ts';
import { type GraphLayout, type LayoutInput, layoutGraph } from './layout.ts';
import { type ArrowMerge, actionScope, type Scope } from './scope.ts';

export interface LoadedLayout {
  scope: Scope;
  layout: GraphLayout;
}

type Slots = Map<string, Promise<LoadedLayout>>;
const cache = new WeakMap<GraphIndex, WeakMap<object, Slots>>();
const WHOLE = {};

/** Lays an action out once per loaded map; stepping through a path never re-runs ELK. A failure is not kept. */
export function loadLayout(
  index: GraphIndex,
  action: CgraphAction,
  merge: ArrowMerge = 'runs',
  run: (input: LayoutInput) => Promise<GraphLayout> = layoutGraph,
  open?: Open,
): Promise<LoadedLayout> {
  let perMap = cache.get(index);
  if (!perMap) {
    perMap = new WeakMap();
    cache.set(index, perMap);
  }
  let slots = perMap.get(open ?? WHOLE);
  if (!slots) {
    slots = new Map();
    perMap.set(open ?? WHOLE, slots);
  }
  const held = slots;
  const slot = `${action.id}|${merge}`;
  let found = held.get(slot);
  if (!found) {
    const scope = actionScope(index, action, merge, open);
    found = run({
      entry: scope.entry,
      nodes: scope.nodes.map(({ node }) => node),
      edges: scope.edges,
    }).then((layout) => ({ scope, layout }));
    const attempt = found;
    attempt.catch(() => {
      if (held.get(slot) === attempt) held.delete(slot);
    });
    held.set(slot, attempt);
  }
  return found;
}
