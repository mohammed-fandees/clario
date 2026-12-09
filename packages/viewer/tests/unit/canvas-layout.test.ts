import { describe, expect, it } from 'vitest';
import { layoutGraph, NODE_HEIGHT, NODE_WIDTH } from '../../src/canvas/layout.ts';
import { actionScope } from '../../src/canvas/scope.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';
import { type Box, segmentCrossesBox } from '../helpers/geometry.ts';

const n = (id: string) => ({ id });
const e = (id: string, from: string, to: string) => ({ id, from, to });

/** a calls b, c and d; b calls e; and a also calls e directly, which skips b's column. */
const skip = {
  entry: 'a',
  nodes: ['a', 'b', 'c', 'd', 'e', 'f'].map(n),
  edges: [
    e('ab', 'a', 'b'),
    e('ac', 'a', 'c'),
    e('ad', 'a', 'd'),
    e('be', 'b', 'e'),
    e('ae', 'a', 'e'),
    e('ef', 'e', 'f'),
  ],
};

const boxOf = (layout: Awaited<ReturnType<typeof layoutGraph>>, id: string): Box => {
  const box = layout.nodes.get(id);
  if (!box) throw new Error(`no box for ${id}`);
  return box;
};

describe('layoutGraph', () => {
  it('sizes every node the same', async () => {
    const layout = await layoutGraph(skip);
    for (const box of layout.nodes.values()) {
      expect([box.width, box.height]).toEqual([NODE_WIDTH, NODE_HEIGHT]);
    }
  });

  it('puts a callee in the column right after its caller, left to right', async () => {
    const layout = await layoutGraph(skip);
    const a = boxOf(layout, 'a');
    const b = boxOf(layout, 'b');
    const e2 = boxOf(layout, 'e');
    expect(b.x).toBeGreaterThan(a.x + a.width);
    expect(e2.x).toBeGreaterThan(b.x + b.width);
    expect(layout.columns.get('e')).toBe(2);
  });

  it('stacks siblings in one column, in call order', async () => {
    const layout = await layoutGraph(skip);
    const [b, c, d] = ['b', 'c', 'd'].map((id) => boxOf(layout, id)) as [Box, Box, Box];
    expect([c.x, d.x]).toEqual([b.x, b.x]);
    expect(b.y).toBeLessThan(c.y);
    expect(c.y).toBeLessThan(d.y);
    expect(c.y - (b.y + b.height)).toBeGreaterThan(0);
  });

  it('never draws one node over another', async () => {
    const layout = await layoutGraph(skip);
    const boxes = [...layout.nodes.values()];
    for (const [i, one] of boxes.entries()) {
      for (const other of boxes.slice(i + 1)) {
        const apart =
          one.x + one.width <= other.x ||
          other.x + other.width <= one.x ||
          one.y + one.height <= other.y ||
          other.y + other.height <= one.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('routes no edge behind a node, even one that skips a column', async () => {
    const layout = await layoutGraph(skip);
    for (const edge of skip.edges) {
      const points = layout.edges.get(edge.id) ?? [];
      expect(points.length).toBeGreaterThanOrEqual(2);
      for (const [id, box] of layout.nodes) {
        for (let i = 1; i < points.length; i++) {
          const crosses = segmentCrossesBox(points[i - 1] as never, points[i] as never, box);
          expect(crosses, `${edge.id} passes behind ${id}`).toBe(false);
        }
      }
    }
  });

  it('starts each edge at its caller and ends it at its callee', async () => {
    const layout = await layoutGraph(skip);
    for (const edge of skip.edges) {
      const points = layout.edges.get(edge.id) ?? [];
      const from = boxOf(layout, edge.from);
      const to = boxOf(layout, edge.to);
      const first = points[0];
      const last = points.at(-1);
      expect(first?.x).toBeCloseTo(from.x + from.width, 0);
      expect(last?.x).toBeCloseTo(to.x, 0);
      expect(first?.y).toBeGreaterThanOrEqual(from.y);
      expect(first?.y).toBeLessThanOrEqual(from.y + from.height);
    }
  });

  it('reports a size that holds every node and edge point', async () => {
    const layout = await layoutGraph(skip);
    for (const box of layout.nodes.values()) {
      expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
      expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
    }
    for (const points of layout.edges.values()) {
      for (const p of points) {
        expect(p.x).toBeLessThanOrEqual(layout.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(layout.height);
      }
    }
  });

  it('gives the same layout for the same input', async () => {
    const one = await layoutGraph(skip);
    const two = await layoutGraph(skip);
    expect([...two.nodes]).toEqual([...one.nodes]);
    expect([...two.edges]).toEqual([...one.edges]);
  });

  it('leaves out a call from a function to itself', async () => {
    const layout = await layoutGraph({ ...skip, edges: [...skip.edges, e('aa', 'a', 'a')] });
    expect(layout.edges.has('aa')).toBe(false);
    expect(layout.edges.has('ab')).toBe(true);
  });

  it('keeps a callee after its caller when two functions call each other', async () => {
    const layout = await layoutGraph({
      entry: 'a',
      nodes: ['a', 'b', 'c'].map(n),
      edges: [e('ab', 'a', 'b'), e('bc', 'b', 'c'), e('cb', 'c', 'b')],
    });
    expect([...['a', 'b', 'c']].map((id) => layout.columns.get(id))).toEqual([0, 1, 2]);
    expect(boxOf(layout, 'c').x).toBeGreaterThan(boxOf(layout, 'b').x);
  });

  it('routes no edge behind a node in a dense graph', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const dense = {
      entry: 'a',
      nodes: ids.map(n),
      edges: [
        e('ab', 'a', 'b'),
        e('ac', 'a', 'c'),
        e('ad', 'a', 'd'),
        e('ag', 'a', 'g'),
        e('be', 'b', 'e'),
        e('ce', 'c', 'e'),
        e('cf', 'c', 'f'),
        e('df', 'd', 'f'),
        e('eg', 'e', 'g'),
        e('fh', 'f', 'h'),
        e('gh', 'g', 'h'),
        e('ah', 'a', 'h'),
      ],
    };
    const layout = await layoutGraph(dense);
    for (const edge of dense.edges) {
      const points = layout.edges.get(edge.id) ?? [];
      for (const id of ids) {
        if (id === edge.from || id === edge.to) continue;
        for (let i = 1; i < points.length; i++) {
          expect(
            segmentCrossesBox(points[i - 1] as never, points[i] as never, boxOf(layout, id)),
          ).toBe(false);
        }
      }
    }
  });

  describe('calls that loop back', () => {
    const ring = {
      entry: 'a',
      nodes: ['a', 'b', 'c'].map(n),
      edges: [e('ab', 'a', 'b'), e('bc', 'b', 'c'), e('ca', 'c', 'a')],
    };

    const noneBehindNodes = (layout: Awaited<ReturnType<typeof layoutGraph>>, ids: string[]) => {
      for (const [edgeId, points] of layout.edges) {
        for (const [id, box] of layout.nodes) {
          if (!ids.includes(id)) continue;
          for (let i = 1; i < points.length; i++) {
            const crosses = segmentCrossesBox(points[i - 1] as never, points[i] as never, box);
            expect(crosses, `${edgeId} passes behind ${id}`).toBe(false);
          }
        }
      }
    };

    it('still draws the call that closes a cycle, from its caller to its callee', async () => {
      const layout = await layoutGraph(ring);
      const route = layout.edges.get('ca') ?? [];
      const caller = boxOf(layout, 'c');
      const callee = boxOf(layout, 'a');
      expect(route.length).toBeGreaterThanOrEqual(2);
      expect(route[0]?.x).toBeCloseTo(caller.x, 0);
      expect(route.at(-1)?.x).toBeCloseTo(callee.x + callee.width, 0);
      expect(route[0]?.y).toBeGreaterThanOrEqual(caller.y);
      expect(route[0]?.y).toBeLessThanOrEqual(caller.y + caller.height);
      expect(route.at(-1)?.y).toBeGreaterThanOrEqual(callee.y);
      expect(route.at(-1)?.y).toBeLessThanOrEqual(callee.y + callee.height);
    });

    it('keeps columns by call depth around a cycle', async () => {
      const layout = await layoutGraph(ring);
      expect(['a', 'b', 'c'].map((id) => layout.columns.get(id))).toEqual([0, 1, 2]);
      expect(boxOf(layout, 'a').x).toBeLessThan(boxOf(layout, 'b').x);
      expect(boxOf(layout, 'b').x).toBeLessThan(boxOf(layout, 'c').x);
    });

    it('routes the looping call clear of every other node', async () => {
      const layout = await layoutGraph(ring);
      noneBehindNodes(layout, ['b']);
      const back = layout.edges.get('ca') ?? [];
      for (let i = 1; i < back.length; i++) {
        expect(segmentCrossesBox(back[i - 1] as never, back[i] as never, boxOf(layout, 'b'))).toBe(
          false,
        );
      }
    });

    it('draws both directions between two functions that call each other', async () => {
      const layout = await layoutGraph({
        entry: 'a',
        nodes: ['a', 'b'].map(n),
        edges: [e('ab', 'a', 'b'), e('ba', 'b', 'a')],
      });
      expect(layout.edges.has('ab')).toBe(true);
      expect(layout.edges.has('ba')).toBe(true);
      expect(layout.edges.get('ab')?.[0]?.x).toBeCloseTo(boxOf(layout, 'a').x + NODE_WIDTH, 0);
      expect(layout.edges.get('ba')?.[0]?.x).toBeCloseTo(boxOf(layout, 'b').x, 0);
    });

    it('lays out a function that calls itself and another cycle together', async () => {
      const layout = await layoutGraph({
        entry: 'a',
        nodes: ['a', 'b'].map(n),
        edges: [e('aa', 'a', 'a'), e('ab', 'a', 'b'), e('ba', 'b', 'a'), e('bb', 'b', 'b')],
      });
      expect(layout.nodes.size).toBe(2);
      expect(layout.edges.has('aa')).toBe(false);
      expect(layout.edges.has('bb')).toBe(false);
      expect(layout.edges.has('ab')).toBe(true);
    });
  });

  describe('a function reached at two depths', () => {
    const dag = {
      entry: 'a',
      nodes: ['a', 'b', 'c', 'd', 'x', 'p', 'q'].map(n),
      edges: [
        e('ab', 'a', 'b'),
        e('bp', 'b', 'p'),
        e('bc', 'b', 'c'),
        e('bq', 'b', 'q'),
        e('cd', 'c', 'd'),
        e('bx', 'b', 'x'),
        e('dx', 'd', 'x'),
      ],
    };

    it('goes in the column after its deepest caller', async () => {
      const layout = await layoutGraph(dag);
      expect(layout.columns.get('x')).toBe(4);
      expect(layout.columns.get('b')).toBe(1);
      expect(boxOf(layout, 'x').x).toBeGreaterThan(boxOf(layout, 'd').x);
    });

    it('draws the call from the shallow caller without passing behind the columns between', async () => {
      const layout = await layoutGraph(dag);
      const route = layout.edges.get('bx') ?? [];
      const xs = route.map((p) => p.x);
      const ys = route.map((p) => p.y);
      for (const id of ['c', 'd', 'p', 'q']) {
        const box = boxOf(layout, id);
        const overlapsBounds =
          Math.min(...xs) < box.x + box.width &&
          Math.max(...xs) > box.x &&
          Math.min(...ys) < box.y + box.height &&
          Math.max(...ys) > box.y;
        const crosses = route.some(
          (point, i) => i > 0 && segmentCrossesBox(route[i - 1] as never, point as never, box),
        );
        expect(crosses, `bx passes behind ${id}`).toBe(false);
        if (overlapsBounds) expect(crosses).toBe(false);
      }
    });
  });

  it('lays out a single node', async () => {
    const layout = await layoutGraph({ entry: 'a', nodes: [n('a')], edges: [] });
    expect(layout.nodes.size).toBe(1);
    expect(layout.edges.size).toBe(0);
  });

  it('keeps edges clear of nodes on a real action', async () => {
    const index = buildGraphIndex(expressAuthGraph());
    const action = index.actionsById.get('act:POST /auth/login');
    if (!action) throw new Error('fixture changed');
    const scope = actionScope(index, action);
    const layout = await layoutGraph({
      entry: scope.entry,
      nodes: scope.nodes.map((entry) => ({ id: entry.node.id })),
      edges: scope.edges,
    });
    for (const edge of scope.edges) {
      const points = layout.edges.get(edge.id) ?? [];
      for (const [id, box] of layout.nodes) {
        for (let i = 1; i < points.length; i++) {
          expect(
            segmentCrossesBox(points[i - 1] as never, points[i] as never, box),
            `${edge.id} behind ${id}`,
          ).toBe(false);
        }
      }
    }
    const loginBox = boxOf(layout, 'src/services/auth.js#AuthService.login');
    const entryBox = boxOf(layout, scope.entry);
    expect(loginBox.x).toBeGreaterThan(entryBox.x);
  });
});
