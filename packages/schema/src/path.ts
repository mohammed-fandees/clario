import { edgeBehavior } from './edges.ts';
import type { CgraphAction, CgraphEdge, CgraphView } from './schema.ts';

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

/** What an action and a view have in common. */
export type Path = Pick<CgraphAction, 'entry' | 'nodes' | 'steps'>;

/**
 * A path with its views put back where they were taken from, and theirs in them. `opens` picks
 * which: by the node a view starts at. The first step that leads into a view opens it.
 */
export function combined(
  path: Path,
  views: readonly CgraphView[],
  edges: ReadonlyMap<string, CgraphEdge>,
  opens: (entry: string) => boolean = () => true,
): Pick<Path, 'nodes' | 'steps'> {
  const byEntry = new Map(views.map((view) => [view.entry, view]));
  const nodes = new Set(path.nodes);
  const opened = new Set([path.entry]);
  const taken = new Set<string>();
  const steps: Path['steps'] = [];
  const add = (from: Path['steps'], base: number): void => {
    for (const step of from) {
      if (taken.has(step.edge)) continue;
      taken.add(step.edge);
      steps.push({ edge: step.edge, depth: base + step.depth });
      const to = edges.get(step.edge)?.to;
      const view = to === undefined ? undefined : byEntry.get(to);
      if (!view || opened.has(view.entry) || !opens(view.entry)) continue;
      opened.add(view.entry);
      for (const id of view.nodes) nodes.add(id);
      add(view.steps, base + step.depth);
    }
  };
  add(path.steps, 0);
  return { nodes: [...nodes].sort(), steps };
}
