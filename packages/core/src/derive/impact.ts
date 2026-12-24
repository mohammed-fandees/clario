import type { CgraphDocument, CgraphNode } from '@clario/schema';
import { outgoing, registeredNodes, registersEntry } from './slice.ts';

export interface ChangedSpan {
  file: string;
  /** Inclusive 1-based line range; omitted when the whole file changed. */
  lines?: readonly [start: number, end: number];
}

export interface ImpactResult {
  /** Nodes whose code the change touches. */
  changed: string[];
  /** The changed nodes and everything that can reach them. */
  affected: string[];
  actions: string[];
  features: string[];
  /** Changed nodes no action is known to reach: unused, or called in a way the scan missed. */
  unmapped: string[];
}

type Span = NonNullable<CgraphNode['span']>;
type Spanned = CgraphNode & { span: Span };

const overlaps = (span: Span, [start, end]: readonly [number, number]): boolean =>
  span[0] <= end && span[2] >= start;

const contains = (outer: Span, inner: Span): boolean =>
  (outer[0] < inner[0] || (outer[0] === inner[0] && outer[1] <= inner[1])) &&
  (outer[2] > inner[2] || (outer[2] === inner[2] && outer[3] >= inner[3]));

/**
 * The blast radius of a change: the nodes it touches, everything upstream that can
 * reach them, and the actions and features those belong to. An action counts when its
 * slice holds any affected node, which also catches changes in hidden utilities
 * through the callers that stay in the slice. `alsoChanged` names nodes the caller knows
 * changed without an edit inside them, such as functions that read a changed top-level const.
 */
export function impact(
  doc: Pick<CgraphDocument, 'nodes' | 'edges' | 'actions'>,
  changes: readonly ChangedSpan[],
  alsoChanged: readonly string[] = [],
): ImpactResult {
  const changed = new Set<string>();
  const known = new Set(doc.nodes.map((node) => node.id));
  for (const id of alsoChanged) if (known.has(id)) changed.add(id);
  for (const { file, lines } of changes) {
    if (lines && lines[0] > lines[1]) {
      throw new Error(`Changed lines for "${file}" run backwards: ${lines[0]}-${lines[1]}`);
    }
    const range = lines ?? ([1, Number.POSITIVE_INFINITY] as const);
    const hit = doc.nodes.flatMap((node) =>
      node.module === file && node.span && overlaps(node.span, range) ? [node as Spanned] : [],
    );
    for (const node of hit) {
      // A change wholly inside a nested function belongs to that function alone.
      const inner = hit.some(
        (other) =>
          other !== node &&
          contains(node.span, other.span) &&
          !contains(other.span, node.span) &&
          lines !== undefined &&
          other.span[0] <= lines[0] &&
          other.span[2] >= lines[1],
      );
      if (!inner) changed.add(node.id);
    }
  }

  const callers = new Map<string, string[]>();
  const entries = registeredNodes(
    doc.edges,
    doc.nodes.flatMap((node) => (node.tags?.includes('entry') ? [node.id] : [])),
  );
  const callees = outgoing({ modules: [], nodes: doc.nodes, edges: doc.edges });
  for (const [from, edges] of callees) {
    for (const edge of edges) {
      if (registersEntry(edge, (id) => entries.has(id))) continue;
      const list = callers.get(edge.to);
      if (list) list.push(from);
      else callers.set(edge.to, [from]);
    }
  }
  const affected = new Set(changed);
  for (const queue = [...changed]; queue.length > 0; ) {
    for (const caller of callers.get(queue.pop() as string) ?? []) {
      if (!affected.has(caller)) {
        affected.add(caller);
        queue.push(caller);
      }
    }
  }

  const mapped = new Set(doc.actions.flatMap((action) => action.nodes));
  for (const queue = [...mapped]; queue.length > 0; ) {
    for (const edge of callees.get(queue.pop() as string) ?? []) {
      if (mapped.has(edge.to) || registersEntry(edge, (id) => entries.has(id))) continue;
      mapped.add(edge.to);
      queue.push(edge.to);
    }
  }

  const actions = doc.actions.filter((action) => action.nodes.some((id) => affected.has(id)));
  return {
    changed: [...changed].sort(),
    affected: [...affected].sort(),
    actions: actions.map((action) => action.id).sort(),
    features: [...new Set(actions.map((action) => action.feature))].sort(),
    unmapped: [...changed].filter((id) => !mapped.has(id)).sort(),
  };
}
