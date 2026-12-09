import { describe, expect, it } from 'vitest';
import { layoutGraph } from '../../src/canvas/layout.ts';
import { segmentCrossesBox } from '../helpers/geometry.ts';

/** A small seeded generator, so a failure names a graph that can be rebuilt. */
const generator = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
};

function randomGraph(seed: number) {
  const next = generator(seed);
  const count = 3 + Math.floor(next() * 8);
  const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}` }));
  const edges = Array.from({ length: count + Math.floor(next() * count * 1.5) }, (_, i) => ({
    id: `e${i}`,
    from: `n${Math.floor(next() * count)}`,
    to: `n${Math.floor(next() * count)}`,
  }));
  return { entry: 'n0', nodes, edges };
}

describe('layout of random call graphs, loops and self-calls included', () => {
  it('keeps callees to the right of callers and edges off other nodes', async () => {
    for (let seed = 1; seed <= 60; seed++) {
      const input = randomGraph(seed);
      const layout = await layoutGraph(input);
      for (const edge of input.edges) {
        if (edge.from === edge.to) continue;
        const route = layout.edges.get(edge.id);
        expect(route, `seed ${seed}: ${edge.id} has no route`).toBeDefined();
        const from = layout.nodes.get(edge.from);
        const to = layout.nodes.get(edge.to);
        if ((layout.columns.get(edge.from) ?? 0) < (layout.columns.get(edge.to) ?? 0)) {
          expect(from?.x, `seed ${seed}: ${edge.id} runs backwards`).toBeLessThan(to?.x ?? 0);
        }
        for (const [id, box] of layout.nodes) {
          if (id === edge.from || id === edge.to) continue;
          for (let i = 1; i < (route?.length ?? 0); i++) {
            const crosses = segmentCrossesBox(route?.[i - 1] as never, route?.[i] as never, box);
            expect(crosses, `seed ${seed}: ${edge.id} passes behind ${id}`).toBe(false);
          }
        }
      }
    }
  }, 60000);
});
