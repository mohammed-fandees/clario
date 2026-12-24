import type { CgraphAction, CgraphDocument, CgraphNode, CgraphView } from '@clario/schema';
import type { Slice } from './slice.ts';

export interface ViewOptions {
  /** A boundary is a view when it has at least this many steps, its own views taken out. */
  minSteps?: number;
  /** Paths up to this many steps are short enough to be told whole. */
  splitOver?: number;
}

export const DEFAULT_VIEWS = {
  minSteps: 25,
  splitOver: 40,
} as const satisfies Required<ViewOptions>;

/** The steps of one node's path, given where paths stop. */
type SliceAt = (node: string, stops: ReadonlySet<string>) => Slice;

/**
 * Which boundaries are worth a path of their own. Small ones first, so a big one is judged by what
 * is left of it: a panel that only holds three big sheets is a line in the page, not a view.
 */
export function pickViews(
  boundaries: readonly string[],
  sliceAt: SliceAt,
  minSteps: number,
): Set<string> {
  const nothing = new Set<string>();
  const sized = [...new Set(boundaries)]
    .map((node) => ({ node, size: sliceAt(node, nothing).steps.length }))
    .filter(({ size }) => size >= minSteps)
    .sort((a, b) => a.size - b.size || (a.node < b.node ? -1 : 1));
  const views = new Set<string>();
  for (const { node } of sized) {
    if (sliceAt(node, views).steps.length >= minSteps) views.add(node);
  }
  return views;
}

/** The views these paths lead into, and those inside them. */
export function viewsOn(
  paths: readonly Pick<Slice, 'nodes'>[],
  views: ReadonlySet<string>,
  sliceAt: SliceAt,
): Map<string, Slice> {
  const found = new Map<string, Slice>();
  const queue = paths.flatMap((path) => path.nodes.filter((id) => views.has(id)));
  for (const node of queue) {
    if (found.has(node)) continue;
    const slice = sliceAt(node, views);
    found.set(node, slice);
    queue.push(...slice.nodes.filter((id) => id !== node && views.has(id)));
  }
  return found;
}

export const viewName = (node: CgraphNode): string =>
  node.name.slice(node.name.lastIndexOf('.') + 1);

/**
 * Where in an action a change is: the names of the views on the shortest way to one that holds a
 * changed node. Empty when it is on the action's own path, or when no view holds it.
 */
export function viewTrail(
  doc: Pick<CgraphDocument, 'actions' | 'views'>,
  action: string,
  changed: readonly string[],
): string[] {
  const start = doc.actions.find((item) => item.id === action);
  const holds = (path: Pick<CgraphAction, 'nodes'>) =>
    changed.some((id) => path.nodes.includes(id));
  if (!start || holds(start)) return [];
  const byEntry = new Map((doc.views ?? []).map((view) => [view.entry, view]));
  const seen = new Set<string>();
  const queue: { path: Pick<CgraphView, 'nodes'>; trail: string[] }[] = [
    { path: start, trail: [] },
  ];
  for (const { path, trail } of queue) {
    for (const id of path.nodes) {
      const view = byEntry.get(id);
      if (!view || seen.has(id)) continue;
      seen.add(id);
      const longer = [...trail, view.name];
      if (holds(view)) return longer;
      queue.push({ path: view, trail: longer });
    }
  }
  return [];
}
