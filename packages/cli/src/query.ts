import type { CgraphDocument, CgraphEdge, CgraphNode } from '@clario/schema';
import { Failure } from './io.ts';

export const shortName = (id: string): string => id.slice(id.indexOf('#') + 1);

const MAX_LISTED = 8;

const ambiguous = (query: string, nodes: readonly CgraphNode[]): Failure => {
  const listed = nodes.slice(0, MAX_LISTED).map((node) => `  ${node.id}`);
  return new Failure(
    `"${query}" matches ${nodes.length} functions. Use the full id:\n${listed.join('\n')}`,
  );
};

/** An exact id, or a name that picks out exactly one function. */
export function findNode(doc: CgraphDocument, query: string): CgraphNode {
  const exact = doc.nodes.find((node) => node.id === query);
  if (exact) return exact;

  const named = doc.nodes.filter(
    (node) => shortName(node.id) === query || node.name === query || node.id.endsWith(`/${query}`),
  );
  if (named.length === 1) return named[0] as CgraphNode;
  if (named.length > 1) throw ambiguous(query, named);

  const needle = query.toLowerCase();
  const close = doc.nodes.filter((node) => node.id.toLowerCase().includes(needle));
  if (close.length > 1) throw ambiguous(query, close);
  const hint = close.length === 1 ? `\nDid you mean:\n  ${(close[0] as CgraphNode).id}` : '';
  throw new Failure(`No function matches "${query}".${hint}`);
}

export interface Related {
  id: string;
  kind: CgraphEdge['kind'];
  at?: [number, number];
  confidence: CgraphEdge['confidence'];
  via?: string;
  await?: true;
}

const byPosition = (a: CgraphEdge, b: CgraphEdge): number =>
  (a.at?.[0] ?? 0) - (b.at?.[0] ?? 0) || (a.at?.[1] ?? 0) - (b.at?.[1] ?? 0);

const byCaller = (a: CgraphEdge, b: CgraphEdge): number =>
  a.from < b.from ? -1 : a.from > b.from ? 1 : byPosition(a, b);

/** Edges into (`callers`) or out of (`callees`) a node: callers by id, callees in source order. */
export function related(
  doc: CgraphDocument,
  node: CgraphNode,
  direction: 'callers' | 'callees',
): Related[] {
  const [near, far] =
    direction === 'callers' ? (['to', 'from'] as const) : (['from', 'to'] as const);
  return doc.edges
    .filter((edge) => edge[near] === node.id)
    .sort(direction === 'callers' ? byCaller : byPosition)
    .map((edge) => {
      const item: Related = { id: edge[far], kind: edge.kind, confidence: edge.confidence };
      if (edge.at) item.at = edge.at;
      if (edge.via) item.via = edge.via;
      if (edge.await) item.await = true;
      return item;
    });
}

export const where = (node: CgraphNode | undefined): string =>
  node?.span ? `${node.module}:${node.span[0]}` : (node?.module ?? '');
