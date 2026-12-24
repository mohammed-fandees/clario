import { describe, expect, it } from 'vitest';
import { type CgraphEdge, chainOf, combined } from '../src/index.ts';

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

describe('combined', () => {
  // page -> a, panel, z; panel -> b, sheet; sheet -> c, and back to panel.
  const links = new Map(
    [
      edge('e:1000', 'page', 'a', 'call'),
      edge('e:1001', 'page', 'panel', 'renders'),
      edge('e:1002', 'page', 'z', 'call'),
      edge('e:2000', 'panel', 'b', 'call'),
      edge('e:2001', 'panel', 'sheet', 'renders'),
      edge('e:3000', 'sheet', 'c', 'call'),
      edge('e:3001', 'sheet', 'panel', 'renders'),
    ].map((item) => [item.id, item]),
  );
  const steps = (...ids: string[]) => ids.map((id) => ({ edge: id, depth: 1 }));
  const page = {
    entry: 'page',
    nodes: ['a', 'page', 'panel', 'z'],
    steps: steps('e:1000', 'e:1001', 'e:1002'),
  };
  const views = [
    {
      id: 'view:panel',
      name: 'panel',
      entry: 'panel',
      nodes: ['b', 'panel', 'sheet'],
      steps: steps('e:2000', 'e:2001'),
    },
    {
      id: 'view:sheet',
      name: 'sheet',
      entry: 'sheet',
      nodes: ['c', 'panel', 'sheet'],
      steps: steps('e:3000', 'e:3001'),
    },
  ];
  const told = (path: { steps: { edge: string; depth: number }[] }) =>
    path.steps.map(({ edge: id, depth }) => `${depth} ${links.get(id)?.to}`);

  it('puts each view where the path leads into it, one level down', () => {
    const whole = combined(page, views, links);
    expect(told(whole)).toEqual(['1 a', '1 panel', '2 b', '2 sheet', '3 c', '3 panel', '1 z']);
    expect(whole.nodes).toEqual(['a', 'b', 'c', 'page', 'panel', 'sheet', 'z']);
  });

  it('opens only the views asked for', () => {
    const some = combined(page, views, links, (entry) => entry === 'panel');
    expect(told(some)).toEqual(['1 a', '1 panel', '2 b', '2 sheet', '1 z']);
    expect(combined(page, views, links, () => false)).toEqual({
      nodes: page.nodes,
      steps: page.steps,
    });
  });

  it('ends on views that lead back into each other, starting from one of them', () => {
    const [panel] = views;
    if (!panel) throw new Error('no view');
    expect(told(combined(panel, views, links))).toEqual(['1 b', '1 sheet', '2 c', '2 panel']);
  });

  it('is the path itself in a map without views', () => {
    expect(combined(page, [], links).steps).toEqual(page.steps);
  });
});
