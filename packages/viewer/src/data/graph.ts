import {
  type CgraphAction,
  type CgraphDocument,
  type CgraphEdge,
  type CgraphFeature,
  type CgraphNode,
  edgeBehavior,
} from '@clario/schema';

export interface GraphIndex {
  document: CgraphDocument;
  nodesById: ReadonlyMap<string, CgraphNode>;
  edgesById: ReadonlyMap<string, CgraphEdge>;
  featuresById: ReadonlyMap<string, CgraphFeature>;
  actionsById: ReadonlyMap<string, CgraphAction>;
  /** Edges that end at a node, in document order. */
  callers: ReadonlyMap<string, readonly CgraphEdge[]>;
  /** Edges that start at a node, in document order (the order the calls appear in the code). */
  callees: ReadonlyMap<string, readonly CgraphEdge[]>;
  actionsByNode: ReadonlyMap<string, readonly string[]>;
  /** Functions set up for others to run: what starts an action, and the middleware in front of it. */
  registered: ReadonlySet<string>;
}

const byId = <T extends { id: string }>(items: readonly T[]): Map<string, T> =>
  new Map(items.map((item) => [item.id, item]));

function group<K, V>(entries: Iterable<readonly [K, V]>): Map<K, V[]> {
  const grouped = new Map<K, V[]>();
  for (const [key, value] of entries) {
    const list = grouped.get(key);
    if (list) list.push(value);
    else grouped.set(key, [value]);
  }
  return grouped;
}

export function buildGraphIndex(document: CgraphDocument): GraphIndex {
  const { nodes, edges, features, actions } = document;
  return {
    document,
    nodesById: byId(nodes),
    edgesById: byId(edges),
    featuresById: byId(features),
    actionsById: byId(actions),
    callers: group(edges.map((edge) => [edge.to, edge] as const)),
    callees: group(edges.map((edge) => [edge.from, edge] as const)),
    registered: new Set([
      ...nodes.flatMap((node) => (node.tags?.includes('entry') ? [node.id] : [])),
      ...edges.flatMap((edge) => (edgeBehavior(edge.kind).chains ? [edge.from, edge.to] : [])),
    ]),
    actionsByNode: group(
      actions.flatMap((action) => action.nodes.map((node) => [node, action.id] as const)),
    ),
  };
}
