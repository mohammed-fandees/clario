import type { CgraphEdge } from './schema.ts';

export interface EdgeBehavior {
  /**
   * Whether execution moves along it. `always`: from anywhere. `on-path`: only where an action's
   * steps list it, since the graph alone doesn't say which of several edges is meant. `never`: it
   * is no step.
   */
  follow: 'always' | 'on-path' | 'never';
  /** A call written out in the code, with arguments to show. */
  direct?: true;
  /** Runs what it was given, so it can also just set up something that runs in an action of its own. */
  registers?: true;
  /** Joins what runs before an action's entry to the function after it. */
  chains?: true;
  /** Nobody could tell what it runs. */
  lost?: true;
  /** What the step says when there are no arguments to show. */
  note: (via?: string) => string;
}

/**
 * All there is to know about each kind of edge. Readers ask here instead of comparing kinds, so a
 * new kind is one more row.
 */
const BEHAVIOR: Readonly<Record<CgraphEdge['kind'], EdgeBehavior>> = {
  call: { follow: 'always', direct: true, note: () => 'no arguments' },
  new: { follow: 'always', direct: true, note: () => 'no arguments' },
  passes: { follow: 'never', note: () => 'handed over, not run here' },
  invokes: { follow: 'always', registers: true, note: () => 'run as a callback' },
  // biome-ignore lint/suspicious/noThenProperty: an edge kind, never awaited.
  then: { follow: 'always', note: () => 'run when the promise settles' },
  event: { follow: 'always', note: (via) => `run on the ${via ?? 'same'} event` },
  next: { follow: 'on-path', chains: true, note: () => 'runs next' },
  dynamic: { follow: 'always', lost: true, note: () => "can't tell what this runs" },
};

/** A kind from a newer writer: its place on a path is known, its meaning isn't. */
const UNKNOWN: EdgeBehavior = {
  follow: 'on-path',
  note: () => 'runs in a way this version of Clario does not know',
};

/** What an edge of this kind means. */
export const edgeBehavior = (kind: string): EdgeBehavior =>
  Object.hasOwn(BEHAVIOR, kind) ? BEHAVIOR[kind as CgraphEdge['kind']] : UNKNOWN;
