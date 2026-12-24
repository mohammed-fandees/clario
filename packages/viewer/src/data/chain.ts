import { type CgraphAction, chainOf } from '@clario/schema';
import type { GraphIndex } from './graph.ts';

const chains = new WeakMap<CgraphAction, readonly string[]>();

/** The action's middleware in the order it runs, then its entry. */
export function chainOnPath(index: GraphIndex, action: CgraphAction): readonly string[] {
  const known = chains.get(action);
  if (known) return known;
  const chain = chainOf(action, index.edgesById);
  chains.set(action, chain);
  return chain;
}

/** Where the path begins: the first middleware, or the entry when nothing runs before it. */
export const startOf = (index: GraphIndex, action: CgraphAction): string =>
  chainOnPath(index, action)[0] ?? action.entry;
