import { describe, expect, it } from 'vitest';
import { coverage } from '../../src/index.ts';
import { external, fn, graphOf } from './helpers.ts';

const E = 'a.js#entry';
const A = 'a.js#a';
const LOST = 'a.js#lost';
const DYNAMIC = 'a.js#<dynamic>';

describe('coverage', () => {
  const graph = graphOf(
    [
      fn(E),
      fn(A),
      fn(LOST),
      fn('a.js#log', { tags: ['utility'] }),
      fn('a.js#<module>', { kind: 'module-init' }),
      external('pkg:x#y'),
      { ...external(DYNAMIC), kind: 'dynamic' },
    ],
    [
      { from: E, to: A, at: [1, 0] },
      { from: E, to: DYNAMIC, at: [2, 0], kind: 'dynamic' },
      { from: LOST, to: DYNAMIC, at: [3, 0], kind: 'dynamic' },
    ],
  );
  const trigger = { kind: 'export' as const, detector: 'fallback' };
  const actions = [
    { id: 'act:e', name: 'e', feature: 'feat:a', trigger, entry: E, nodes: [E, A], steps: [] },
  ];

  it('counts the functions on a path, leaving out packages, noise and top-level code', () => {
    expect(coverage({ ...graph, actions })).toMatchObject({ functions: 3, reached: 2 });
  });

  it('counts what is only inside a view', () => {
    const views = [{ id: 'view:l', name: 'l', entry: LOST, nodes: [LOST], steps: [] }];
    expect(coverage({ ...graph, actions, views })).toMatchObject({ functions: 3, reached: 3 });
  });

  it('counts the calls nothing is known about', () => {
    expect(coverage({ ...graph, actions }).unknownCalls).toBe(2);
  });
});
