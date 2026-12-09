import type { CgraphAction, CgraphEdge, CgraphNode, SourceSpan } from '@clario/schema';
import { qualifiedName } from '../canvas/labels.ts';
import type { GraphIndex } from '../data/graph.ts';

export interface ReceivedRow {
  label: string;
  /** The expression passed in, or null when nothing on this path supplies it. */
  value: string | null;
}

export interface RelatedNode {
  nodeId: string;
  name: string;
  line: number | undefined;
  await: boolean;
}

export interface NodeDetails {
  node: CgraphNode;
  title: string;
  place: string;
  chips: string[];
  received: { heading: string; rows: ReceivedRow[] };
  /** Calls this node makes on the path, in order. */
  calls: RelatedNode[];
  callers: RelatedNode[];
  /** Lines in this node's own code where those calls happen. */
  callLines: Set<number>;
  source: { file: string; span: SourceSpan } | undefined;
  packageName: string | undefined;
}

const PACKAGE_PREFIX = /^(pkg|unresolved):/;

/** Everything the inspector shows about one node, as seen from one action's path. */
export function describeNode(
  index: GraphIndex,
  action: CgraphAction,
  nodeId: string,
): NodeDetails | undefined {
  const node = index.nodesById.get(nodeId);
  if (!node) return undefined;

  const pathEdges = action.steps.flatMap(({ edge }) => {
    const found = index.edgesById.get(edge);
    return found ? [found] : [];
  });
  const inEdge = pathEdges.find((edge) => edge.to === nodeId);
  const isEntry = action.entry === nodeId;
  const name = (id: string) => {
    if (id === action.entry) return action.name;
    const other = index.nodesById.get(id);
    return other ? qualifiedName(other) : id;
  };
  const related = (edge: CgraphEdge, id: string): RelatedNode => ({
    nodeId: id,
    name: name(id),
    line: edge.at?.[0],
    await: edge.await ?? false,
  });

  const calls = pathEdges.filter((edge) => edge.from === nodeId).map((e) => related(e, e.to));
  const callers = (index.callers.get(nodeId) ?? [])
    .filter((edge) => edge.kind !== 'passes')
    .map((e) => related(e, e.from));

  const external = PACKAGE_PREFIX.test(node.module);
  const supplied = new Map(
    (inEdge?.args ?? []).flatMap((arg) => (arg.param ? [[arg.param, arg.expr] as const] : [])),
  );
  const rows: ReceivedRow[] = node.params?.length
    ? node.params.map((param) => ({ label: param, value: supplied.get(param) ?? null }))
    : (inEdge?.args ?? []).map((arg, i) => ({ label: `arg ${i + 1}`, value: arg.expr }));

  return {
    node,
    title: isEntry ? action.name : qualifiedName(node),
    place: external
      ? `${node.module.replace(PACKAGE_PREFIX, '')} package`
      : `${node.module}${node.span ? `:${node.span[0]}` : ''}`,
    chips: [
      node.kind,
      ...(node.async ? ['async'] : []),
      ...(node.exported ? ['exported'] : []),
      ...(node.tags ?? []),
      ...(inEdge ? [inEdge.confidence] : []),
    ],
    received: { heading: inEdge ? 'Received on this path' : 'Parameters', rows },
    calls,
    callers,
    callLines: new Set(calls.flatMap((call) => (call.line === undefined ? [] : [call.line]))),
    source: !external && node.span ? { file: node.module, span: node.span } : undefined,
    packageName: external ? node.module.replace(PACKAGE_PREFIX, '') : undefined,
  };
}
