import {
  type CallSite,
  type Claim,
  changeEdges,
  type DetectedEntry,
  type Graph,
  type PackageInfo,
  type Plugin,
} from '@clario/core';
import { type CgraphEdge, edgeBehavior } from '@clario/schema';
import { commander } from './plugins/commander.ts';
import { events } from './plugins/events.ts';
import { express } from './plugins/express.ts';
import { fallback } from './plugins/fallback.ts';
import { hono } from './plugins/hono.ts';
import { next } from './plugins/next.ts';
import { nodeBin } from './plugins/node-bin.ts';
import { react } from './plugins/react.ts';
import { reactQuery } from './plugins/react-query.ts';
import { reactRouter } from './plugins/react-router.ts';
import { script } from './plugins/script.ts';
import { start } from './plugins/start.ts';

/** Specific plugins first; `fallback` last, so it only adds what they missed. */
export const PLUGINS: readonly Plugin[] = [
  events,
  nodeBin,
  express,
  hono,
  commander,
  react,
  reactQuery,
  reactRouter,
  next,
  script,
  start,
  fallback,
];

export interface PluginInput {
  graph: Graph;
  calls: readonly CallSite[];
  packageJson?: PackageInfo;
  exported?: NonNullable<Parameters<NonNullable<Plugin['detect']>>[0]['exported']>;
  programs?: readonly string[];
  active?: readonly string[];
}

export interface PluginResult {
  /** The graph with what the plugins know about who runs what. */
  graph: Graph;
  entries: DetectedEntry[];
  /** Where a long path can be split. */
  boundaries: string[];
}

/** Lets every plugin whose library the project uses add its edges, then its entries. */
export function runPlugins(
  { graph: linked, calls, packageJson, exported, programs, active }: PluginInput,
  plugins: readonly Plugin[] = PLUGINS,
): PluginResult {
  const imported = new Set(
    linked.modules.flatMap((module) => module.imports.map((item) => item.from)),
  );
  const running = plugins.filter(
    ({ packages }) => packages?.some((name) => imported.has(`pkg:${name}`)) ?? true,
  );

  const links = running.flatMap((plugin) => plugin.link?.({ graph: linked, calls }) ?? []);
  const graph = changeEdges(
    linked,
    links.flatMap(({ edges }) => edges),
    claimedEdges(
      linked,
      links.flatMap(({ claims }) => claims ?? []),
    ),
  );

  const found = new Map<string, DetectedEntry>();
  for (const plugin of running) {
    const detected = plugin.detect?.({
      graph,
      calls,
      found: [...found.values()],
      ...(exported ? { exported } : {}),
      ...(programs ? { programs } : {}),
      ...(active ? { active } : {}),
      ...(packageJson ? { packageJson } : {}),
    });
    for (const entry of detected ?? []) {
      found.set(`${entry.node}\0${JSON.stringify(entry.trigger)}`, entry);
    }
  }
  const entries = [...found.values()].sort(
    (a, b) => compare(a.node, b.node) || compare(a.name, b.name),
  );
  const boundaries = running.flatMap((plugin) => plugin.boundaries?.({ graph, calls }) ?? []);
  return { graph, entries, boundaries: [...new Set(boundaries)].sort() };
}

/** The adapter's guesses about functions these calls hand over. */
function claimedEdges(graph: Graph, claims: readonly Claim[]): Set<CgraphEdge> {
  const keyOf = (from: string, to: string, at: readonly number[] | undefined) =>
    JSON.stringify([from, to, at]);
  const claimed = new Set(
    claims.flatMap(({ site, argument }) =>
      (site.handed ?? [])
        .filter((item) => argument === undefined || item.argument === argument)
        .map((item) => keyOf(site.owner, item.node, item.at)),
    ),
  );
  return new Set(
    graph.edges.filter(
      (edge) =>
        edgeBehavior(edge.kind).registers && claimed.has(keyOf(edge.from, edge.to, edge.at)),
    ),
  );
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
