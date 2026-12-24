import type { Graph } from '../graph.ts';
import { outgoing } from './slice.ts';

export interface NoiseOptions {
  /** Words that mark a node as noise wherever they appear in its id: `logger`, `assert`. */
  ignore?: readonly string[];
  /** A shared helper needs at least this many actions using it. */
  minActions?: number;
  /** ... and this share of all actions. */
  minShare?: number;
  /** Utilities are leaves in practice: at most this many distinct callees. */
  maxFanOut?: number;
  /** ... and small: at most this many lines. */
  maxLines?: number;
}

export const DEFAULT_NOISE = {
  ignore: ['logger', 'logging', 'console', 'assert', 'debug'],
  minActions: 3,
  minShare: 0.6,
  maxFanOut: 2,
  maxLines: 20,
} as const satisfies Required<NoiseOptions>;

export interface ActionSlice {
  entry: string;
  nodes: readonly string[];
  /** Functions that run before the entry. Being shared is their job, so that alone is not noise. */
  before?: readonly string[];
}

/**
 * `src/lib/logger.js#assertAdmin` -> `logger`, `js`, `assert`, `admin`. Folders are left out:
 * a file under `src/console/` is not noise because of where it lives.
 */
const words = (id: string): string[] => {
  const hash = id.indexOf('#');
  const file = (hash < 0 ? '' : id.slice(0, hash)).split('/').at(-1) ?? '';
  return `${file}#${hash < 0 ? id : id.slice(hash + 1)}`
    .split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
};

/**
 * Nodes that clutter every action without being what it does. A node qualifies when
 * its name is on the ignore list, or when it is a small leaf that most actions share.
 * Entries and externals are never noise.
 */
export function findUtilities(
  graph: Graph,
  slices: readonly ActionSlice[],
  options: NoiseOptions = {},
): Set<string> {
  const rules = { ...DEFAULT_NOISE, ...options };
  const ignore = new Set(rules.ignore.map((word) => word.toLowerCase()));
  const entries = new Set(slices.map((slice) => slice.entry));
  const middleware = new Set(slices.flatMap((slice) => slice.before ?? []));
  const out = outgoing(graph);

  const usedBy = new Map<string, number>();
  for (const slice of slices) {
    for (const id of slice.nodes) usedBy.set(id, (usedBy.get(id) ?? 0) + 1);
  }

  const utilities = new Set<string>();
  for (const node of graph.nodes) {
    if (node.kind === 'external' || node.kind === 'dynamic' || entries.has(node.id)) continue;
    if (words(node.id).some((word) => ignore.has(word))) {
      utilities.add(node.id);
      continue;
    }
    if (middleware.has(node.id)) continue;
    const actions = usedBy.get(node.id) ?? 0;
    const callees = new Set((out.get(node.id) ?? []).map((edge) => edge.to)).size;
    const lines = node.span ? node.span[2] - node.span[0] + 1 : Number.POSITIVE_INFINITY;
    if (
      actions >= rules.minActions &&
      actions / slices.length >= rules.minShare &&
      callees <= rules.maxFanOut &&
      lines <= rules.maxLines
    ) {
      utilities.add(node.id);
    }
  }
  return utilities;
}
