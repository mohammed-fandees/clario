import { describe, expect, it } from 'vitest';
import { type CgraphEdge, chainOf } from '../src/index.ts';

const edge = (id: string, from: string, to: string, kind: CgraphEdge['kind']): CgraphEdge => ({
  id,
  from,
  to,
  kind,
  confidence: 'likely',
});
const edges = new Map(
  [
    edge('e:0001', 'guard', 'verify', 'call'),
    edge('e:0002', 'guard', 'role', 'next'),
    edge('e:0003', 'role', 'list', 'next'),
    edge('e:0004', 'list', 'find', 'call'),
  ].map((item) => [item.id, item]),
);
const action = (...ids: string[]) => ({
  entry: 'list',
  steps: ids.map((id) => ({ edge: id, depth: 1 })),
});

describe('chainOf', () => {
  it('lists what runs before the entry, then the entry', () => {
    expect(chainOf(action('e:0001', 'e:0002', 'e:0003', 'e:0004'), edges)).toEqual([
      'guard',
      'role',
      'list',
    ]);
  });

  it('is the entry alone when nothing hands over to it', () => {
    expect(chainOf(action('e:0004'), edges)).toEqual(['list']);
    expect(chainOf(action(), edges)).toEqual(['list']);
  });
});
