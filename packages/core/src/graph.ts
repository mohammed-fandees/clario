import { createHash } from 'node:crypto';
import type { CgraphEdge, CgraphNode } from '@clario/schema';
import type { AnalysisResult, EdgeDraft, ModuleLinks } from './adapter.ts';

export interface Graph {
  modules: ModuleLinks[];
  nodes: CgraphNode[];
  edges: CgraphEdge[];
}

/** The adapters produced a graph that can't be written: every problem is listed. */
export class GraphError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
    this.name = 'GraphError';
  }
}

const MIN_ID_HEX = 4;

/**
 * Merges adapter results into one graph in the order the `.cgraph` file stores it:
 * modules and nodes by id, edges by source then call site. Edge ids are content
 * hashes, so the output doesn't depend on input order.
 */
export function assembleGraph(results: AnalysisResult | readonly AnalysisResult[]): Graph {
  const parts = Array.isArray(results) ? results : [results as AnalysisResult];
  const modules = parts.flatMap((part) => part.modules);
  const nodes = parts.flatMap((part) => part.nodes);
  const drafts = parts.flatMap((part) => part.edges);

  const problems = [
    ...duplicates(modules.map((m) => m.id)).map((id) => `duplicate module "${id}"`),
    ...duplicates(nodes.map((n) => n.id)).map((id) => `duplicate node "${id}"`),
    ...duplicates(drafts.map(edgeKey)).map((key) => {
      const edge = drafts.find((draft) => edgeKey(draft) === key) as EdgeDraft;
      return `duplicate edge ${edge.from} -> ${edge.to} (${edge.kind}) at ${site(edge)}`;
    }),
  ];
  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const edge of drafts) {
    for (const end of [edge.from, edge.to]) {
      if (!nodeIds.has(end)) {
        problems.push(unknownEnd(edge, end));
      }
    }
  }
  if (problems.length > 0) throw new GraphError(problems);

  return {
    modules: [...modules].sort(byId),
    nodes: [...nodes].sort(byId),
    edges: withIds(drafts).sort(compareEdges),
  };
}

/**
 * The graph with some edges taken out and others put in; an edge it already has is not repeated.
 * Every edge gets its id again, since a new one can share a prefix.
 */
export function changeEdges(
  graph: Graph,
  added: readonly EdgeDraft[],
  removed: ReadonlySet<CgraphEdge> = new Set(),
): Graph {
  if (added.length === 0 && removed.size === 0) return graph;
  const nodeIds = new Set(graph.nodes.map((node) => node.id));
  const drafts = new Map<string, EdgeDraft>();
  for (const edge of graph.edges) {
    if (removed.has(edge)) continue;
    const { id: _, ...draft } = edge;
    drafts.set(edgeKey(draft), draft);
  }
  const problems: string[] = [];
  for (const edge of added) {
    const missing = [edge.from, edge.to].find((id) => !nodeIds.has(id));
    if (missing !== undefined) problems.push(unknownEnd(edge, missing));
    if (!drafts.has(edgeKey(edge))) drafts.set(edgeKey(edge), edge);
  }
  if (problems.length > 0) throw new GraphError(problems);
  return { ...graph, edges: withIds([...drafts.values()]).sort(compareEdges) };
}

const unknownEnd = (edge: EdgeDraft, end: string): string =>
  `edge ${edge.from} -> ${edge.to} at ${site(edge)} points to unknown node "${end}"`;

const byId = (a: { id: string }, b: { id: string }): number => compare(a.id, b.id);

function compare(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function site(edge: EdgeDraft): string {
  return edge.at ? `${edge.at[0]}:${edge.at[1]}` : '-';
}

function edgeKey(edge: EdgeDraft): string {
  return `${edge.from}|${edge.to}|${edge.kind}|${edge.at ? site(edge) : ''}`;
}

function duplicates(keys: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const key of keys) (seen.has(key) ? repeated : seen).add(key);
  return [...repeated];
}

/** `e:` + the shortest sha1 prefix (at least 4 hex) no other edge shares. */
function withIds(drafts: readonly EdgeDraft[]): CgraphEdge[] {
  const hashes = drafts.map((edge) => createHash('sha1').update(edgeKey(edge)).digest('hex'));
  const sorted = [...hashes].sort();
  const position = new Map<string, number>();
  sorted.forEach((hash, i) => {
    if (!position.has(hash)) position.set(hash, i);
  });
  return drafts.map((edge, i) => {
    const hash = hashes[i] as string;
    const at = position.get(hash) as number;
    const shared = Math.max(
      commonPrefix(hash, sorted[at - 1] ?? ''),
      commonPrefix(hash, sorted[at + 1] ?? ''),
    );
    return { id: `e:${hash.slice(0, Math.max(MIN_ID_HEX, shared + 1))}`, ...edge };
  });
}

function commonPrefix(a: string, b: string): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length++;
  return length;
}

/** Source, then call site (edges without one sort as line 0, so first), then target and kind. */
function compareEdges(a: CgraphEdge, b: CgraphEdge): number {
  return (
    compare(a.from, b.from) ||
    compare(a.at?.[0] ?? 0, b.at?.[0] ?? 0) ||
    compare(a.at?.[1] ?? 0, b.at?.[1] ?? 0) ||
    compare(a.to, b.to) ||
    compare(a.kind, b.kind)
  );
}
