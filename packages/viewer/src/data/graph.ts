import {
  type CgraphAction,
  type CgraphDocument,
  type CgraphEdge,
  type CgraphFeature,
  type CgraphNode,
  type CgraphView,
  edgeBehavior,
  sharedViews,
} from '@clario/schema';

import { viewPath } from './views.ts';

export interface GraphIndex {
  document: CgraphDocument;
  nodesById: ReadonlyMap<string, CgraphNode>;
  edgesById: ReadonlyMap<string, CgraphEdge>;
  featuresById: ReadonlyMap<string, CgraphFeature>;
  actionsById: ReadonlyMap<string, CgraphAction>;
  /** Actions and views alike: everything that can be selected. */
  pathsById: ReadonlyMap<string, CgraphAction>;
  viewsByEntry: ReadonlyMap<string, CgraphView>;
  /** Views most pages lead into, such as a dialog: listed apart from a page's own. */
  sharedViews: ReadonlySet<string>;
  /** The paths a node is on itself, views included. */
  pathsByNode: ReadonlyMap<string, readonly string[]>;
  /** Edges that end at a node, in document order. */
  callers: ReadonlyMap<string, readonly CgraphEdge[]>;
  /** Edges that start at a node, in document order (the order the calls appear in the code). */
  callees: ReadonlyMap<string, readonly CgraphEdge[]>;
  /** The actions that run a node, also through their views. */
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

function actionsByNode(
  actions: readonly CgraphAction[],
  views: readonly CgraphView[],
  pathsByNode: ReadonlyMap<string, readonly string[]>,
): Map<string, readonly string[]> {
  const viewsById = byId(views);
  const order = new Map(actions.map((action, i) => [action.id, i]));
  /** The actions that lead into a view, through any number of others. */
  const leading = new Map<string, readonly string[]>();
  for (const view of views) {
    const seen = new Set([view.id]);
    const found: string[] = [];
    for (const id of seen) {
      const entry = viewsById.get(id)?.entry;
      if (entry === undefined) found.push(id);
      else for (const up of pathsByNode.get(entry) ?? []) seen.add(up);
    }
    leading.set(view.id, found);
  }
  return new Map(
    [...pathsByNode].map(([node, paths]) => {
      const ids = new Set(paths.flatMap((id) => leading.get(id) ?? [id]));
      return [node, [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))];
    }),
  );
}

export function buildGraphIndex(document: CgraphDocument): GraphIndex {
  const { nodes, edges, features, actions, views = [] } = document;
  const paths = [...actions, ...views.map(viewPath)];
  const pathsByNode = group(
    paths.flatMap((path) => path.nodes.map((node) => [node, path.id] as const)),
  );
  return {
    document,
    nodesById: byId(nodes),
    edgesById: byId(edges),
    featuresById: byId(features),
    actionsById: byId(actions),
    pathsById: byId(paths),
    viewsByEntry: new Map(views.map((view) => [view.entry, view])),
    sharedViews: sharedViews(document),
    pathsByNode,
    callers: group(edges.map((edge) => [edge.to, edge] as const)),
    callees: group(edges.map((edge) => [edge.from, edge] as const)),
    registered: new Set([
      ...nodes.flatMap((node) => (node.tags?.includes('entry') ? [node.id] : [])),
      ...edges.flatMap((edge) => (edgeBehavior(edge.kind).chains ? [edge.from, edge.to] : [])),
    ]),
    actionsByNode: actionsByNode(actions, views, pathsByNode),
  };
}
