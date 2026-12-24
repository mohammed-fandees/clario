import type { CallSite, EdgeDraft, Graph, ValueRef } from '@clario/core';
import type { CgraphNode } from '@clario/schema';

export const str = (value: string): ValueRef => ({ kind: 'string', value });
export const fn = (node: string): ValueRef => ({ kind: 'function', node });

export const binding = (id: string, init?: ValueRef): ValueRef =>
  init ? { kind: 'binding', binding: id, init } : { kind: 'binding', binding: id };

/** A call fact, wrapped as a value so it can be a receiver; `.site` is the fact itself. */
export const call = (
  fields: Partial<CallSite> & { callee: string },
): Extract<ValueRef, { kind: 'call' }> => ({
  kind: 'call',
  site: { module: 'src/app.js', owner: 'src/app.js#<module>', args: [], at: [1, 0], ...fields },
});

export const node = (id: string, kind: CgraphNode['kind'], exported = false): CgraphNode => {
  const module = id.slice(0, id.indexOf('#'));
  const result: CgraphNode = {
    id,
    kind,
    name: id.slice(id.indexOf('#') + 1),
    module,
    span: [1, 0, 2, 0],
  };
  if (exported) result.exported = true;
  return result;
};

/** A module that does nothing but import these project files, as a bin that starts a server does. */
export const importer = (id: string, ...from: string[]): Graph['modules'][number] => ({
  id,
  language: 'javascript',
  imports: from.map((file) => ({ from: file, names: [], kind: 'esm' as const })),
  exports: [],
});

export const graphOf = (
  nodes: CgraphNode[],
  edges: (Pick<EdgeDraft, 'from' | 'to' | 'kind'> & Partial<EdgeDraft>)[] = [],
  modules: Graph['modules'] = [],
): Graph => ({
  modules,
  nodes,
  edges: edges.map((edge, i) => ({
    id: `e:${String(i).padStart(4, '0')}`,
    confidence: 'certain',
    ...edge,
  })),
});
