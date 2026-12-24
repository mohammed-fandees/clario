import { type CgraphAction, type CgraphView, combined } from '@clario/schema';
import type { GraphIndex } from './graph.ts';

/** Whether a long path is drawn with its views as single steps, or with all of them in place. */
export type ViewMode = 'split' | 'combined';

/** A view as something to select and walk, the way an action is. */
export const viewPath = (view: CgraphView): CgraphAction => ({
  ...view,
  feature: '',
  trigger: { kind: 'export', detector: 'view' },
});

const joined = new WeakMap<CgraphAction, CgraphAction>();

/** The path with this id as `mode` shows it. The same object each time, since layouts are kept by it. */
export function pathOf(
  index: GraphIndex,
  id: string | null,
  mode: ViewMode,
): CgraphAction | undefined {
  const path = id === null ? undefined : index.pathsById.get(id);
  if (!path || mode === 'split' || viewsIn(index, path).length === 0) return path;
  const known = joined.get(path);
  if (known) return known;
  const views = index.document.views ?? [];
  const whole = { ...path, ...combined(path, views, index.edgesById) };
  joined.set(path, whole);
  return whole;
}

const inside = new WeakMap<CgraphAction, readonly CgraphView[]>();

/** The views a path leads into, in the order it reaches them. */
export function viewsIn(index: GraphIndex, path: CgraphAction): readonly CgraphView[] {
  const known = inside.get(path);
  if (known) return known;
  const found = new Set<CgraphView>();
  for (const { edge } of path.steps) {
    const to = index.edgesById.get(edge)?.to;
    const view = to === undefined || to === path.entry ? undefined : index.viewsByEntry.get(to);
    if (view) found.add(view);
  }
  const views = [...found];
  inside.set(path, views);
  return views;
}

/**
 * The paths that lead to a view, outermost first: an action, then the views in between. The
 * shortest way there is, from `root` when it leads there. Empty for an action or an unknown id.
 */
export function trailTo(index: GraphIndex, id: string, root?: string | null): string[] {
  if (!index.pathsById.has(id) || index.actionsById.has(id)) return [];
  const search = (starts: readonly string[]): string[] | undefined => {
    const cameFrom = new Map<string, string | undefined>(starts.map((start) => [start, undefined]));
    for (const at of cameFrom.keys()) {
      const path = index.pathsById.get(at);
      for (const view of path ? viewsIn(index, path) : []) {
        if (cameFrom.has(view.id)) continue;
        cameFrom.set(view.id, at);
        if (view.id !== id) continue;
        const trail: string[] = [];
        for (let up: string | undefined = at; up !== undefined; up = cameFrom.get(up)) {
          trail.unshift(up);
        }
        return trail;
      }
    }
    return undefined;
  };
  return (root ? search([root]) : undefined) ?? search([...index.actionsById.keys()]) ?? [];
}

/** Whether each path in `trail` leads into the next one, and the last into `id`. */
export function isTrail(index: GraphIndex, trail: readonly string[], id: string): boolean {
  const [first] = trail;
  if (first === undefined || !index.actionsById.has(first)) return false;
  return trail.every((at, i) => {
    const path = index.pathsById.get(at);
    const next = trail[i + 1] ?? id;
    return path !== undefined && viewsIn(index, path).some((view) => view.id === next);
  });
}
