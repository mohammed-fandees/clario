import { createMemoryBridge } from '@clario/host-bridge';
import type { CgraphAction } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { actionScope } from '../../src/canvas/scope.ts';
import {
  allOf,
  defaultOpen,
  nextLevel,
  openTo,
  smallerCalls,
  visibleNodes,
} from '../../src/data/folding.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { pathSteps } from '../../src/data/steps.ts';
import { createViewerStore } from '../../src/state/store.ts';
import { LONG, longGraph, WIDE, wideGraph } from '../fixtures/graphs.ts';

const { page, part } = WIDE;
const index = buildGraphIndex(wideGraph());
const action = index.actionsById.get(WIDE.action) as CgraphAction;
const big = [25, 26, 27, 28, 29].map(part);

describe('a function that calls a great many', () => {
  it('shows the ten that do the most, in the order they run, and keeps the rest back', () => {
    const hidden = smallerCalls(index, action).get(page);
    expect(hidden?.size).toBe(20);
    for (const id of big) expect(hidden?.has(id)).toBe(false);
    const open = defaultOpen(index, action);
    const shown = pathSteps(index, action, open).filter((step) => step.edge.from === page);
    expect(shown.map((step) => step.edge.to)).toEqual([0, 1, 2, 3, 4].map(part).concat(big));
  });

  it('draws no card and no arrow for those kept back', () => {
    const { nodes, edges } = actionScope(index, action, 'runs', defaultOpen(index, action));
    expect(nodes.map((item) => item.node.id)).not.toContain(part(10));
    expect(edges.filter((edge) => edge.from === page)).toHaveLength(10);
    expect(nodes.find((item) => item.node.id === page)?.smaller).toBe(20);
  });

  it('shows all of them when asked', () => {
    const open = new Set([...defaultOpen(index, action), allOf(page)]);
    expect(visibleNodes(index, action, open).has(part(10))).toBe(true);
    expect(pathSteps(index, action, open)).toHaveLength(WIDE.steps);
  });

  it('opens the rest on the way to one of them, and as the last level', () => {
    expect(openTo(index, action, new Set([page]), part(10)).has(allOf(page))).toBe(true);
    expect(openTo(index, action, new Set([page]), part(27)).has(allOf(page))).toBe(false);
    const all = nextLevel(index, action, defaultOpen(index, action));
    expect(pathSteps(index, action, all)).toHaveLength(WIDE.steps);
  });

  it('is left alone on a short path, and when it calls no more than twelve', () => {
    const doc = wideGraph();
    const [short] = doc.actions;
    if (!short) throw new Error('fixture changed');
    short.steps = short.steps.slice(0, 30);
    expect(smallerCalls(buildGraphIndex(doc), short).size).toBe(0);
    const long = buildGraphIndex(longGraph());
    expect(smallerCalls(long, long.actionsById.get(LONG.action) as CgraphAction).size).toBe(0);
  });

  it('leads a link to a hidden step', async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: wideGraph() }));
    store.getState().selectAction(WIDE.action);
    store.getState().goToWholeStep(12);
    expect(store.getState().open.has(allOf(page))).toBe(true);
    expect(store.getState().wholeStep()).toBe(12);
    store.getState().toggleSmaller(page);
    expect(store.getState().open.has(allOf(page))).toBe(false);
  });
});
