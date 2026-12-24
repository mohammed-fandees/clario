import type { CgraphAction, CgraphEdge, CgraphNode, SourceSpan } from '@clario/schema';
import { qualifiedName } from '../canvas/labels.ts';
import { chainOnPath } from '../data/chain.ts';
import type { GraphIndex } from '../data/graph.ts';

export interface ReceivedRow {
  label: string;
  /** The expression passed in, or null when nothing on this path supplies it. */
  value: string | null;
}

export interface RelatedNode {
  nodeId: string;
  name: string;
  /** Every line the call is made from. */
  lines: number[];
  await: boolean;
}

export interface NodeDetails {
  node: CgraphNode;
  title: string;
  place: string;
  chips: string[];
  /** `missing` says where a parameter with no value on the path comes from. */
  received: { heading: string; rows: ReceivedRow[]; missing: string };
  /** Calls this node makes on the path, in order. */
  calls: RelatedNode[];
  callers: RelatedNode[];
  /** The call that brought the path here. */
  from: RelatedNode | undefined;
  /** Lines in this node's own code where those calls happen. */
  callLines: Set<number>;
  source: { file: string; span: SourceSpan } | undefined;
  packageName: string | undefined;
}

const PACKAGE_PREFIX = /^(pkg|unresolved):/;

/** What a step hands over, or why there is nothing to show. */
export function describeCall(edge: CgraphEdge): { args?: string; note?: string } {
  switch (edge.kind) {
    case 'invokes':
      return { note: 'run as a callback' };
    case 'then':
      return { note: 'run when the promise settles' };
    case 'event':
      return { note: `run on the ${edge.via ?? 'same'} event` };
    case 'next':
      return { note: 'runs next' };
    case 'dynamic':
      return { note: "can't tell what this runs" };
    default: {
      const args = (edge.args ?? []).map((arg) => arg.expr).join(', ');
      return args ? { args } : { note: 'no arguments' };
    }
  }
}

/** The same function called from several lines is one entry. */
function groupCalls(items: readonly RelatedNode[]): RelatedNode[] {
  const byNode = new Map<string, RelatedNode>();
  for (const item of items) {
    const known = byNode.get(item.nodeId);
    if (!known) byNode.set(item.nodeId, { ...item, lines: [...item.lines] });
    else known.lines.push(...item.lines.filter((line) => !known.lines.includes(line)));
  }
  return [...byNode.values()];
}

const ENTRY_SOURCE: Partial<Record<CgraphAction['trigger']['kind'], string>> = {
  http: 'from the request',
  cli: 'from the command line',
  bin: 'from the command line',
  event: 'from the event',
  ui: 'from the event',
};

/** Where an action's entry gets its parameters from. */
export const entrySource = (action: CgraphAction): string =>
  ENTRY_SOURCE[action.trigger.kind] ?? 'from its caller';

/** What a node is called on a path: the entry goes by its action's name. */
export function nameOnPath(index: GraphIndex, action: CgraphAction, id: string): string {
  if (id === action.entry) return action.name;
  const node = index.nodesById.get(id);
  return node ? qualifiedName(node) : id;
}

/** A stand-in path for a function no action runs: the function itself and the calls it makes. */
export function looseAction(index: GraphIndex, node: CgraphNode): CgraphAction {
  const calls = (index.callees.get(node.id) ?? []).filter(
    (edge) => edge.kind !== 'passes' && edge.kind !== 'next',
  );
  return {
    id: '',
    name: qualifiedName(node),
    feature: '',
    trigger: { kind: 'export', detector: '' },
    entry: node.id,
    nodes: [node.id],
    steps: calls.map((edge) => ({ edge: edge.id, depth: 1 })),
  };
}

/**
 * Everything the inspector shows about one node, as seen from one action's path.
 * `current` is the call the path is on: a function called twice shows what this call passed.
 */
export function describeNode(
  index: GraphIndex,
  action: CgraphAction,
  nodeId: string,
  current?: CgraphEdge,
): NodeDetails | undefined {
  const node = index.nodesById.get(nodeId);
  if (!node) return undefined;

  const pathEdges = action.steps.flatMap(({ edge }) => {
    const found = index.edgesById.get(edge);
    return found ? [found] : [];
  });
  const inEdge = current?.to === nodeId ? current : pathEdges.find((edge) => edge.to === nodeId);
  const getsRequest = chainOnPath(index, action).includes(nodeId);
  const related = (edge: CgraphEdge, id: string): RelatedNode => ({
    nodeId: id,
    name: nameOnPath(index, action, id),
    lines: edge.at ? [edge.at[0]] : [],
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
    title: nameOnPath(index, action, nodeId),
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
    received: {
      heading: inEdge ? 'Received on this path' : 'Parameters',
      rows,
      missing: getsRequest
        ? entrySource(action)
        : inEdge && inEdge.kind !== 'call' && inEdge.kind !== 'new'
          ? 'set by the code that runs it'
          : 'not passed',
    },
    calls: groupCalls(calls),
    callers: groupCalls(callers),
    from: inEdge && related(inEdge, inEdge.from),
    callLines: new Set(calls.flatMap((call) => call.lines)),
    source: !external && node.span ? { file: node.module, span: node.span } : undefined,
    packageName: external ? node.module.replace(PACKAGE_PREFIX, '') : undefined,
  };
}
