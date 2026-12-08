import type { CgraphNode } from '@clario/schema';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type AnalysisResult, assembleGraph, type EdgeDraft, GraphError } from '../src/index.ts';

const fn = (id: string): CgraphNode => {
  const module = id.slice(0, id.indexOf('#'));
  return { id, kind: 'function', name: id.slice(id.indexOf('#') + 1), module, span: [1, 0, 2, 1] };
};

const call = (from: string, to: string, at: [number, number], extra: Partial<EdgeDraft> = {}) =>
  ({ from, to, kind: 'call', at, confidence: 'certain', ...extra }) satisfies EdgeDraft;

const project = (edges: EdgeDraft[]): AnalysisResult => ({
  modules: [
    { id: 'src/b.js', language: 'javascript', imports: [], exports: ['b'] },
    { id: 'src/a.js', language: 'javascript', imports: [], exports: ['a'] },
  ],
  nodes: [fn('src/b.js#b'), fn('src/a.js#a'), fn('src/a.js#helper')],
  edges,
  calls: [],
});

describe('assembleGraph', () => {
  it('sorts modules and nodes by id, and edges by source then call site', () => {
    const graph = assembleGraph(
      project([
        call('src/b.js#b', 'src/a.js#a', [3, 2]),
        call('src/a.js#a', 'src/b.js#b', [9, 4]),
        call('src/a.js#a', 'src/a.js#helper', [2, 8]),
        call('src/a.js#a', 'src/b.js#b', [2, 1]),
      ]),
    );
    expect(graph.modules.map((m) => m.id)).toEqual(['src/a.js', 'src/b.js']);
    expect(graph.nodes.map((n) => n.id)).toEqual(['src/a.js#a', 'src/a.js#helper', 'src/b.js#b']);
    expect(graph.edges.map((e) => [e.from, e.at])).toEqual([
      ['src/a.js#a', [2, 1]],
      ['src/a.js#a', [2, 8]],
      ['src/a.js#a', [9, 4]],
      ['src/b.js#b', [3, 2]],
    ]);
  });

  it('gives each edge a short id from its content', () => {
    const [edge] = assembleGraph(project([call('src/a.js#a', 'src/b.js#b', [2, 1])])).edges;
    // sha1("src/a.js#a|src/b.js#b|call|2:1")
    expect(edge?.id).toBe('e:0337');
  });

  it('lengthens ids only as far as needed to keep them unique', () => {
    const edges = Array.from({ length: 2000 }, (_, i) =>
      call('src/a.js#a', 'src/b.js#b', [i + 1, 0]),
    );
    const ids = assembleGraph(project(edges)).edges.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^e:[0-9a-f]{4,}$/.test(id))).toBe(true);
    expect(ids.some((id) => id.length > 6)).toBe(true);
    expect(ids.filter((id) => id.length === 6).length).toBeGreaterThan(1900);
  });

  it('merges results from several adapters', () => {
    const graph = assembleGraph([
      project([]),
      {
        modules: [{ id: 'src/c.py', language: 'python', imports: [], exports: [] }],
        nodes: [fn('src/c.py#c')],
        edges: [call('src/c.py#c', 'src/a.js#a', [1, 0])],
        calls: [],
      },
    ]);
    expect(graph.modules.map((m) => m.id)).toEqual(['src/a.js', 'src/b.js', 'src/c.py']);
    expect(graph.edges).toHaveLength(1);
  });

  it('rejects edges whose endpoints are not nodes', () => {
    expect(() => assembleGraph(project([call('src/a.js#a', 'src/a.js#gone', [1, 0])]))).toThrow(
      new GraphError([
        'edge src/a.js#a -> src/a.js#gone at 1:0 points to unknown node "src/a.js#gone"',
      ]),
    );
  });

  it('rejects duplicate modules, nodes and call sites', () => {
    const input = project([
      call('src/a.js#a', 'src/b.js#b', [1, 0]),
      call('src/a.js#a', 'src/b.js#b', [1, 0], { await: true }),
    ]);
    input.modules.push({ id: 'src/a.js', language: 'javascript', imports: [], exports: [] });
    input.nodes.push(fn('src/b.js#b'));
    expect(() => assembleGraph(input)).toThrow(
      new GraphError([
        'duplicate module "src/a.js"',
        'duplicate node "src/b.js#b"',
        'duplicate edge src/a.js#a -> src/b.js#b (call) at 1:0',
      ]),
    );
  });

  it('keeps edges without a call site first among edges from the same node', () => {
    const graph = assembleGraph(
      project([
        call('src/a.js#a', 'src/b.js#b', [1, 0]),
        { from: 'src/a.js#a', to: 'src/a.js#helper', kind: 'passes', confidence: 'certain' },
      ]),
    );
    expect(graph.edges.map((e) => e.kind)).toEqual(['passes', 'call']);
  });

  it('orders edges from one call site by target, then kind', () => {
    const graph = assembleGraph(
      project([
        call('src/a.js#a', 'src/b.js#b', [4, 2], { kind: 'new' }),
        call('src/a.js#a', 'src/b.js#b', [4, 2]),
        call('src/a.js#a', 'src/a.js#helper', [4, 2]),
      ]),
    );
    expect(graph.edges.map((e) => `${e.to} ${e.kind}`)).toEqual([
      'src/a.js#helper call',
      'src/b.js#b call',
      'src/b.js#b new',
    ]);
  });

  it('names an edge without a call site with "-" when it is rejected', () => {
    expect(() =>
      assembleGraph(
        project([{ from: 'src/a.js#a', to: 'src/x.js#x', kind: 'passes', confidence: 'certain' }]),
      ),
    ).toThrow('edge src/a.js#a -> src/x.js#x at - points to unknown node "src/x.js#x"');
  });
});

describe('assembleGraph properties', () => {
  const ids = ['src/a.js#a', 'src/a.js#helper', 'src/b.js#b'];
  const edgeArb = fc.record({
    from: fc.constantFrom(...ids),
    to: fc.constantFrom(...ids),
    kind: fc.constantFrom('call', 'new', 'passes', 'then', 'event') as fc.Arbitrary<
      EdgeDraft['kind']
    >,
    at: fc.tuple(fc.integer({ min: 1, max: 50 }), fc.integer({ min: 0, max: 80 })),
    confidence: fc.constant('certain' as const),
  });
  const uniqueEdges = fc.uniqueArray(edgeArb, {
    selector: (e) => `${e.from}|${e.to}|${e.kind}|${e.at.join(':')}`,
    maxLength: 60,
  });

  it('is deterministic: input order never changes the output', () => {
    fc.assert(
      fc.property(uniqueEdges, fc.func(fc.integer()), (edges, rank) => {
        const shuffled = [...edges].sort((a, b) => rank(a) - rank(b));
        expect(assembleGraph(project(shuffled))).toEqual(assembleGraph(project(edges)));
      }),
    );
  });

  it('never leaves an edge pointing at a missing node, and never repeats an id', () => {
    fc.assert(
      fc.property(uniqueEdges, fc.constantFrom(...ids, 'src/x.js#ghost'), (edges, extra) => {
        const input = project([...edges, call('src/a.js#a', extra, [99, 0])]);
        let graph: ReturnType<typeof assembleGraph>;
        try {
          graph = assembleGraph(input);
        } catch (error) {
          expect(error).toBeInstanceOf(GraphError);
          expect(extra).toBe('src/x.js#ghost');
          return;
        }
        const nodeIds = new Set(graph.nodes.map((n) => n.id));
        for (const edge of graph.edges) {
          expect(nodeIds.has(edge.from) && nodeIds.has(edge.to)).toBe(true);
        }
        expect(new Set(graph.edges.map((e) => e.id)).size).toBe(graph.edges.length);
      }),
    );
  });
});
