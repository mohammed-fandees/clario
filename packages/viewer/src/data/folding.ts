import { type CgraphAction, type CgraphEdge, edgeBehavior } from '@clario/schema';
import { chainOnPath } from './chain.ts';
import type { GraphIndex } from './graph.ts';
import { pathSteps } from './steps.ts';

/** Past this many steps, a path drawn whole is too small to read. */
export const OPEN_LIMIT = 40;

/** The functions of a path whose calls are shown. Anything else is drawn folded. */
export type Open = ReadonlySet<string>;

const calls = new WeakMap<CgraphAction, ReadonlyMap<string, readonly CgraphEdge[]>>();

/** The path's calls by the function that makes them, in the order they run. Handing over is no call. */
export function callsOnPath(
  index: GraphIndex,
  action: CgraphAction,
): ReadonlyMap<string, readonly CgraphEdge[]> {
  const known = calls.get(action);
  if (known) return known;
  const byCaller = new Map<string, CgraphEdge[]>();
  for (const step of action.steps) {
    const edge = index.edgesById.get(step.edge);
    if (!edge || edgeBehavior(edge.kind).chains) continue;
    const list = byCaller.get(edge.from);
    if (list) list.push(edge);
    else byCaller.set(edge.from, [edge]);
  }
  calls.set(action, byCaller);
  return byCaller;
}

/** A function that calls more than this many shows only those that do the most. */
const WIDE = 12;
const SHOWN_OF_WIDE = 10;

/** In `Open`: every call of this function is shown, the smaller ones too. */
export const allOf = (id: string): string => `${id}\n*`;

const smaller = new WeakMap<CgraphAction, ReadonlyMap<string, ReadonlySet<string>>>();

/**
 * For each function that calls a great many on a long path, the callees kept back until asked for:
 * all but the ten with the most behind them. A page calls fifty things, and most are one-liners.
 */
export function smallerCalls(
  index: GraphIndex,
  action: CgraphAction,
): ReadonlyMap<string, ReadonlySet<string>> {
  const known = smaller.get(action);
  if (known) return known;
  const found = new Map<string, ReadonlySet<string>>();
  smaller.set(action, found);
  if (pathSteps(index, action).length <= OPEN_LIMIT) return found;
  const byCaller = callsOnPath(index, action);
  /** How many calls lie behind a function on this path; a view counts with all it holds. */
  const weightOf = (id: string): number => {
    const seen = new Set([id]);
    let weight = 0;
    for (const at of seen) {
      const calls = byCaller.get(at);
      weight += calls?.length ?? index.viewsByEntry.get(at)?.steps.length ?? 0;
      for (const edge of calls ?? []) seen.add(edge.to);
    }
    return weight;
  };
  for (const [caller, edges] of byCaller) {
    const callees = [...new Set(edges.map((edge) => edge.to))];
    if (callees.length <= WIDE) continue;
    // The sort is stable, so among equals the ones that run first stay.
    const byWeight = callees
      .map((id) => ({ id, weight: weightOf(id) }))
      .sort((a, b) => b.weight - a.weight);
    found.set(caller, new Set(byWeight.slice(SHOWN_OF_WIDE).map(({ id }) => id)));
  }
  return found;
}

/** Whether a call is shown: its caller is open, and it is not one of those kept back. */
export function isCallShown(
  index: GraphIndex,
  action: CgraphAction,
  open: Open,
  call: { from: string; to: string },
): boolean {
  if (!open.has(call.from)) return false;
  if (open.has(allOf(call.from))) return true;
  return !smallerCalls(index, action).get(call.from)?.has(call.to);
}

/** The middleware and the entry, and what can be reached from them through open functions only. */
export function visibleNodes(index: GraphIndex, action: CgraphAction, open: Open): Set<string> {
  const byCaller = callsOnPath(index, action);
  const visible = new Set(chainOnPath(index, action));
  for (const id of visible) {
    if (!open.has(id)) continue;
    for (const edge of byCaller.get(id) ?? []) {
      if (isCallShown(index, action, open, edge)) visible.add(edge.to);
    }
  }
  return visible;
}

/** `open` plus every visible function that is still folded; with none left, plus what is kept back. */
export function nextLevel(index: GraphIndex, action: CgraphAction, open: Open): Open {
  const byCaller = callsOnPath(index, action);
  const more = [...visibleNodes(index, action, open)].filter((id) => byCaller.has(id));
  if (more.some((id) => !open.has(id))) return new Set([...open, ...more]);
  const wide = [...smallerCalls(index, action).keys()].filter((id) => open.has(id));
  return new Set([...open, ...wide.map(allOf)]);
}

const defaults = new WeakMap<CgraphAction, Open>();

/** A short path starts open whole; a long one opens level by level until the next would be too many. */
export function defaultOpen(index: GraphIndex, action: CgraphAction): Open {
  const known = defaults.get(action);
  if (known) return known;
  let open: Open = new Set([action.entry, ...callsOnPath(index, action).keys()]);
  if (pathSteps(index, action).length > OPEN_LIMIT) {
    open = new Set([action.entry]);
    for (;;) {
      const wider = nextLevel(index, action, open);
      if (wider.size === open.size || [...wider].some((id) => id.endsWith(allOf('')))) break;
      if (pathSteps(index, action, wider).length > OPEN_LIMIT) break;
      open = wider;
    }
  }
  defaults.set(action, open);
  return open;
}

/** `open` plus the callers that lead from the start to `target`, along the call that first reaches each. */
export function openTo(index: GraphIndex, action: CgraphAction, open: Open, target: string): Open {
  const reachedFrom = new Map<string, string>();
  const queue = [...chainOnPath(index, action)];
  const seen = new Set(queue);
  for (const id of queue) {
    for (const edge of callsOnPath(index, action).get(id) ?? []) {
      if (seen.has(edge.to)) continue;
      seen.add(edge.to);
      reachedFrom.set(edge.to, id);
      queue.push(edge.to);
    }
  }
  const wider = new Set(open);
  const kept = smallerCalls(index, action);
  for (let to = target, id = reachedFrom.get(to); id !== undefined; id = reachedFrom.get(to)) {
    wider.add(id);
    if (kept.get(id)?.has(to)) wider.add(allOf(id));
    to = id;
  }
  return wider;
}
