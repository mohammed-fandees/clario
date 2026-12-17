import { describe, expect, it } from 'vitest';
import { type DetectedEntry, derive, sliceFrom } from '../../src/index.ts';
import { fn, graphOf } from './helpers.ts';

const COUNT = 3000;

/** `COUNT` entry functions, each calling a shared helper that calls a leaf. */
const wide = () => {
  const nodes = [fn('src/lib.js#helper'), fn('src/lib.js#leaf')];
  const edges = [
    { from: 'src/lib.js#helper', to: 'src/lib.js#leaf', at: [1, 1] as [number, number] },
  ];
  const entries: DetectedEntry[] = [];
  for (let i = 0; i < COUNT; i++) {
    const id = `src/m${i}.js#handler${i}`;
    nodes.push(fn(id));
    edges.push({ from: id, to: 'src/lib.js#helper', at: [1, 1] });
    entries.push({
      node: id,
      name: `GET /r${i}`,
      trigger: { kind: 'http', detector: 'express', method: 'GET', path: `/r${i}` },
    });
  }
  return { graph: graphOf(nodes, edges), entries };
};

describe('derive on a graph with thousands of entries', () => {
  it('slices every action without rebuilding the graph for each one', () => {
    const { graph, entries } = wide();
    const started = performance.now();
    const derived = derive({ graph, entries });
    const elapsed = performance.now() - started;

    expect(derived.actions).toHaveLength(COUNT);
    expect(elapsed).toBeLessThan(3000);
  });

  it('gives the same slice whether it is asked for the graph or a prepared index', () => {
    const { graph, entries } = wide();
    const entry = (entries[7] as DetectedEntry).node;
    const direct = sliceFrom(graph, entry, { maxDepth: 6 });
    const derived = derive({ graph, entries: [entries[7] as DetectedEntry] });
    expect(derived.actions[0]?.nodes).toEqual(direct.nodes);
    expect(derived.actions[0]?.steps).toEqual(direct.steps);
  });
});
