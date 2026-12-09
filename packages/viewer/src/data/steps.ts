import type { CgraphAction, CgraphEdge } from '@clario/schema';
import type { GraphIndex } from './graph.ts';

export interface PathStep {
  /** The first call of the step: the one the timeline lands on. */
  edge: CgraphEdge;
  /** Every call the step stands for, in order; more than one when the same call repeats. */
  edges: CgraphEdge[];
  count: number;
}

const sameCall = (a: CgraphEdge, b: CgraphEdge) =>
  a.from === b.from && a.to === b.to && a.kind === b.kind;

/**
 * The steps a person walks through. Calls to the same function that follow each other
 * are one step, because replaying them one by one shows nothing new.
 */
export function pathSteps(index: GraphIndex, action: CgraphAction): PathStep[] {
  const steps: PathStep[] = [];
  let depth: number | undefined;
  for (const step of action.steps) {
    const edge = index.edgesById.get(step.edge);
    if (!edge) continue;
    const last = steps.at(-1);
    if (last && depth === step.depth && sameCall(last.edge, edge)) {
      last.edges.push(edge);
      last.count += 1;
    } else {
      steps.push({ edge, edges: [edge], count: 1 });
    }
    depth = step.depth;
  }
  return steps;
}
