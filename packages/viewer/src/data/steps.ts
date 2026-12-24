import { type CgraphAction, type CgraphEdge, edgeBehavior } from '@clario/schema';
import { isCallShown, type Open, visibleNodes } from './folding.ts';
import type { GraphIndex } from './graph.ts';

export interface PathStep {
  /** The first call of the step: the one the timeline lands on. */
  edge: CgraphEdge;
  /** Every call the step stands for, in order; more than one when the same call repeats. */
  edges: CgraphEdge[];
  count: number;
  /** How many calls deep it is: 1 for a call the entry makes. */
  depth: number;
}

const sameCall = (a: CgraphEdge, b: CgraphEdge) =>
  a.from === b.from && a.to === b.to && a.kind === b.kind;

/** Several panels ask for the same steps on every render, and a long path has thousands. */
const cache = new WeakMap<CgraphAction, WeakMap<object, PathStep[]>>();
const WHOLE = {};

/**
 * The steps a person walks through. Calls to the same function that follow each other
 * are one step, because replaying them one by one shows nothing new. With `open`, only the calls
 * made by functions that are visible and open count, and every middleware handing over.
 */
export function pathSteps(index: GraphIndex, action: CgraphAction, open?: Open): PathStep[] {
  const slot = open ?? WHOLE;
  let perAction = cache.get(action);
  if (!perAction) {
    perAction = new WeakMap();
    cache.set(action, perAction);
  }
  const known = perAction.get(slot);
  if (known) return known;
  const steps = collect(index, action, open);
  perAction.set(slot, steps);
  return steps;
}

function collect(index: GraphIndex, action: CgraphAction, open: Open | undefined): PathStep[] {
  const visible = open && visibleNodes(index, action, open);
  const steps: PathStep[] = [];
  let depth: number | undefined;
  for (const step of action.steps) {
    const edge = index.edgesById.get(step.edge);
    if (!edge) continue;
    const isShown = !open || (visible?.has(edge.from) && isCallShown(index, action, open, edge));
    if (!isShown && !edgeBehavior(edge.kind).chains) continue;
    const last = steps.at(-1);
    if (last && depth === step.depth && sameCall(last.edge, edge)) {
      last.edges.push(edge);
      last.count += 1;
    } else {
      steps.push({ edge, edges: [edge], count: 1, depth: step.depth });
    }
    depth = step.depth;
  }
  return steps;
}
