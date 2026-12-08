import type { CgraphEdge, CgraphNode } from '@clario/schema';
import type { Graph } from '../../src/index.ts';

export const fn = (id: string, extra: Partial<CgraphNode> = {}): CgraphNode => {
  const module = id.slice(0, id.indexOf('#'));
  return {
    id,
    kind: 'function',
    name: id.slice(id.indexOf('#') + 1),
    module,
    span: [1, 0, 3, 1],
    ...extra,
  };
};

export const external = (id: string): CgraphNode => ({
  id,
  kind: 'external',
  name: id.slice(id.indexOf('#') + 1),
  module: id.slice(0, id.indexOf('#')),
});

export interface EdgeSpec {
  from: string;
  to: string;
  at: [number, number];
  kind?: CgraphEdge['kind'];
  await?: boolean;
  /** Overrides the derived id, for tests that must tell call-site order from id order. */
  id?: string;
}

const hex = (value: number) => value.toString(16).padStart(2, '0');

/** Tests name the edges they expect by source and call site, so ids are derived from those. */
export const edgeId = (from: string, at: [number, number]) =>
  `e:${hex(from.length)}${hex(at[0])}${hex(at[1])}`;

export const graphOf = (nodes: CgraphNode[], edges: EdgeSpec[]): Graph => ({
  modules: [],
  nodes,
  edges: edges.map((spec) => {
    const edge: CgraphEdge = {
      id: spec.id ?? edgeId(spec.from, spec.at),
      from: spec.from,
      to: spec.to,
      kind: spec.kind ?? 'call',
      at: spec.at,
      confidence: 'certain',
    };
    if (spec.await) edge.await = true;
    return edge;
  }),
});
