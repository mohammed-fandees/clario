import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { sliceFrom } from '../../src/index.ts';
import { edgeId, external, fn, graphOf } from './helpers.ts';

const E = 'a.js#entry';
const A = 'a.js#a';
const B = 'a.js#b';
const C = 'a.js#c';

describe('sliceFrom: step order', () => {
  it('orders steps depth-first by call-site position, whatever the edge order', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: B, at: [6, 2] },
        { from: E, to: A, at: [5, 2] },
        { from: A, to: C, at: [9, 2] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 5 });
    expect(slice.steps).toEqual([
      { edge: edgeId(E, [5, 2]), depth: 1 },
      { edge: edgeId(A, [9, 2]), depth: 2 },
      { edge: edgeId(E, [6, 2]), depth: 1 },
    ]);
    expect(slice.nodes).toEqual([A, B, C, E]);
  });

  it('orders what happens at one place by turn: the call, what it is given, what it settles into', () => {
    const at: [number, number] = [5, 2];
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at, kind: 'then', id: 'e:0001' },
        { from: E, to: B, at, kind: 'invokes', id: 'e:0002' },
        { from: E, to: C, at, kind: 'call', id: 'e:0003' },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      'e:0003',
      'e:0002',
      'e:0001',
    ]);
  });

  it('orders calls on the same line by column', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B)],
      [
        { from: E, to: A, at: [5, 9], id: 'e:0001' },
        { from: E, to: B, at: [5, 2], id: 'e:ffff' },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      'e:ffff',
      'e:0001',
    ]);
  });

  it('runs an awaited async callee to completion before the next sibling', () => {
    const graph = graphOf(
      [fn(E), fn(A, { async: true }), fn(B), fn(C)],
      [
        { from: E, to: A, at: [2, 2], await: true },
        { from: E, to: B, at: [3, 2] },
        { from: A, to: C, at: [8, 2] },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      edgeId(E, [2, 2]),
      edgeId(A, [8, 2]),
      edgeId(E, [3, 2]),
    ]);
  });

  it('defers what a call to an async function does when nobody awaits it', () => {
    const graph = graphOf(
      [fn(E), fn(A, { async: true }), fn(B), fn(C)],
      [
        { from: E, to: A, at: [2, 2] },
        { from: E, to: B, at: [3, 2] },
        { from: A, to: C, at: [8, 2] },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      edgeId(E, [2, 2]),
      edgeId(E, [3, 2]),
      edgeId(A, [8, 2]),
    ]);
  });

  it('runs a synchronous callee inline even without await', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [2, 2] },
        { from: E, to: B, at: [3, 2] },
        { from: A, to: C, at: [8, 2] },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      edgeId(E, [2, 2]),
      edgeId(A, [8, 2]),
      edgeId(E, [3, 2]),
    ]);
  });

  it('puts a then-handler after the call that produces the promise', () => {
    const graph = graphOf(
      [fn(E), fn(A, { async: true }), fn(B)],
      [
        { from: E, to: B, at: [4, 10], kind: 'then' },
        { from: E, to: A, at: [4, 2] },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).steps.map((s) => s.edge)).toEqual([
      edgeId(E, [4, 2]),
      edgeId(E, [4, 10]),
    ]);
  });
});

describe('sliceFrom: what a slice follows', () => {
  it('follows call, new, invokes, then and event edges, and not passes', () => {
    const [n, i, t, v, p] = ['a.js#n', 'a.js#i', 'a.js#t', 'a.js#v', 'a.js#p'] as const;
    const graph = graphOf(
      [fn(E), fn(A), fn(n), fn(i), fn(t), fn(v), fn(p)],
      [
        { from: E, to: A, at: [1, 0], kind: 'call' },
        { from: E, to: n, at: [2, 0], kind: 'new' },
        { from: E, to: i, at: [3, 0], kind: 'invokes' },
        { from: E, to: t, at: [4, 0], kind: 'then' },
        { from: E, to: v, at: [5, 0], kind: 'event' },
        { from: E, to: p, at: [6, 0], kind: 'passes' },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 5 }).nodes).toEqual([A, E, i, n, t, v]);
  });

  it('visits a node once but still records every edge that reaches it', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0] },
        { from: E, to: B, at: [2, 0] },
        { from: A, to: C, at: [3, 0] },
        { from: B, to: C, at: [4, 0] },
        { from: C, to: E, at: [5, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 9 });
    expect(slice.steps).toEqual([
      { edge: edgeId(E, [1, 0]), depth: 1 },
      { edge: edgeId(A, [3, 0]), depth: 2 },
      { edge: edgeId(C, [5, 0]), depth: 3 },
      { edge: edgeId(E, [2, 0]), depth: 1 },
      { edge: edgeId(B, [4, 0]), depth: 2 },
    ]);
  });

  it('does not re-enter a caller that is still being walked when a cycle leads back to it', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0] },
        { from: E, to: B, at: [2, 0] },
        { from: A, to: E, at: [3, 0] },
        { from: A, to: C, at: [4, 0] },
      ],
    );
    expect(sliceFrom(graph, E, { maxDepth: 9 }).steps.map((s) => s.edge)).toEqual([
      edgeId(E, [1, 0]),
      edgeId(A, [3, 0]),
      edgeId(A, [4, 0]),
      edgeId(E, [2, 0]),
    ]);
  });
});

describe('sliceFrom: cut-offs', () => {
  it('stops where the path only registers a function that has an action of its own', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0], kind: 'invokes' },
        { from: E, to: B, at: [2, 0] },
        { from: E, to: C, at: [3, 0], kind: 'invokes' },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 5, entries: new Set([E, A, B]) });
    expect(slice.nodes).toEqual([B, C, E]);
  });

  it('stops at externals: they are leaves of the slice', () => {
    const ext = 'pkg:bcrypt#compare';
    const graph = graphOf(
      [fn(E), external(ext), fn(A)],
      [
        { from: E, to: ext, at: [1, 0] },
        { from: ext, to: A, at: [2, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 5 });
    expect(slice.nodes).toEqual([E, ext]);
    expect(slice.steps).toEqual([{ edge: edgeId(E, [1, 0]), depth: 1 }]);
  });

  it('stops at the depth limit', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0] },
        { from: A, to: B, at: [2, 0] },
        { from: B, to: C, at: [3, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 2 });
    expect(slice.nodes).toEqual([A, B, E]);
    expect(slice.steps.map((s) => s.depth)).toEqual([1, 2]);
  });

  it('measures depth along the shortest path, however the walk reaches a node', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0] },
        { from: A, to: B, at: [2, 0] },
        { from: B, to: C, at: [3, 0] },
        { from: E, to: B, at: [4, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 2 });
    expect(slice.nodes).toEqual([A, B, C, E]);
    expect(slice.steps.map((s) => s.depth)).toEqual([1, 2, 2, 1]);
  });

  it('does not enter hidden nodes or what only they reach', () => {
    const graph = graphOf(
      [fn(E), fn(A), fn(B), fn(C)],
      [
        { from: E, to: A, at: [1, 0] },
        { from: E, to: B, at: [2, 0] },
        { from: B, to: C, at: [3, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 5, hidden: new Set([B]) });
    expect(slice.nodes).toEqual([A, E]);
    expect(slice.steps).toEqual([{ edge: edgeId(E, [1, 0]), depth: 1 }]);
  });

  it('never hides the entry itself', () => {
    const graph = graphOf(
      [fn(E), fn(A)],
      [
        { from: A, to: E, at: [1, 0] },
        { from: E, to: A, at: [2, 0] },
      ],
    );
    const slice = sliceFrom(graph, E, { maxDepth: 5, hidden: new Set([E]) });
    expect(slice.nodes).toEqual([A, E]);
  });

  it('is just the entry when it calls nothing', () => {
    expect(sliceFrom(graphOf([fn(E)], []), E, { maxDepth: 5 })).toEqual({ nodes: [E], steps: [] });
  });
});

describe('sliceFrom: properties', () => {
  const graphArb = fc
    .record({
      size: fc.integer({ min: 1, max: 8 }),
      links: fc.array(fc.tuple(fc.nat(7), fc.nat(7), fc.boolean()), { maxLength: 24 }),
      depth: fc.integer({ min: 1, max: 6 }),
    })
    .map(({ size, links, depth }) => {
      const ids = Array.from({ length: size }, (_, i) => `p.js#n${i}`);
      const edges = links.map(([from, to, awaited], i) => ({
        from: ids[from % size] as string,
        to: ids[to % size] as string,
        at: [i + 1, 0] as [number, number],
        await: awaited,
      }));
      return { ids, edges, depth };
    });

  it('every node is reachable from the entry and every step stays inside the slice', () => {
    fc.assert(
      fc.property(graphArb, ({ ids, edges, depth }) => {
        const graph = graphOf(
          ids.map((id) => fn(id, { async: true })),
          edges,
        );
        const entry = ids[0] as string;
        const slice = sliceFrom(graph, entry, { maxDepth: depth });
        const byId = new Map(graph.edges.map((e) => [e.id, e]));
        const reached = new Set([entry]);
        for (const step of slice.steps) {
          const edge = byId.get(step.edge);
          expect(slice.nodes).toContain(edge?.from);
          expect(slice.nodes).toContain(edge?.to);
          expect(step.depth).toBeLessThanOrEqual(depth);
          reached.add(edge?.to as string);
        }
        expect([...reached].sort()).toEqual(slice.nodes);
        expect(new Set(slice.steps.map((s) => s.edge)).size).toBe(slice.steps.length);
      }),
    );
  });

  it('gives the same slice twice', () => {
    fc.assert(
      fc.property(graphArb, ({ ids, edges, depth }) => {
        const graph = graphOf(
          ids.map((id) => fn(id)),
          edges,
        );
        const entry = ids[0] as string;
        expect(sliceFrom(graph, entry, { maxDepth: depth })).toEqual(
          sliceFrom(graph, entry, { maxDepth: depth }),
        );
      }),
    );
  });
});
