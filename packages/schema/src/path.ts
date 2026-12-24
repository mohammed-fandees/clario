import { edgeBehavior } from './edges.ts';
import type { CgraphAction, CgraphEdge } from './schema.ts';

/**
 * The functions a request goes through by `next`, in order, ending with the action's entry:
 * its middleware, then the handler. Just the entry when nothing runs before it.
 */
export function chainOf(
  action: Pick<CgraphAction, 'entry' | 'steps'>,
  edges: ReadonlyMap<string, CgraphEdge>,
): string[] {
  const handovers = action.steps.flatMap(({ edge }) => {
    const found = edges.get(edge);
    return found && edgeBehavior(found.kind).chains ? [found] : [];
  });
  const first = handovers[0];
  return first ? [first.from, ...handovers.map((edge) => edge.to)] : [action.entry];
}
