import { createMemoryBridge } from '@clario/host-bridge';
import { parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { actionScope } from '../../src/canvas/scope.ts';
import { defaultOpen, OPEN_LIMIT, openTo, visibleNodes } from '../../src/data/folding.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { pathSteps } from '../../src/data/steps.ts';
import { createViewerStore } from '../../src/state/store.ts';
import { expressAuthGraph, LONG, longGraph } from '../fixtures/graphs.ts';

const { entry, service, helper } = LONG;
const index = buildGraphIndex(longGraph());
const action = index.actionsById.get(LONG.action);
if (!action) throw new Error('fixture changed');

const targets = (open: ReadonlySet<string>) =>
  pathSteps(index, action, open).map((step) => step.edge.to);

it('uses a fixture the format accepts', () => {
  const parsed = parseCgraph(longGraph());
  expect(parsed.ok ? [] : parsed.issues).toEqual([]);
});

describe('defaultOpen', () => {
  it('opens a short path whole', () => {
    const short = buildGraphIndex(expressAuthGraph());
    const login = short.actionsById.get('act:POST /auth/login');
    if (!login) throw new Error('fixture changed');
    expect(pathSteps(short, login, defaultOpen(short, login))).toEqual(pathSteps(short, login));
  });

  it('opens a long one level by level, as far as it stays readable', () => {
    expect(LONG.steps).toBeGreaterThan(OPEN_LIMIT);
    expect(targets(defaultOpen(index, action))).toEqual([0, 1, 2, 3, 4].map(service));
  });

  it('gives the same set each time, so a layout is reused', () => {
    expect(defaultOpen(index, action)).toBe(defaultOpen(index, action));
  });
});

describe('a folded path', () => {
  it('shows what an opened function calls, in place', () => {
    const open = new Set([entry, service(1)]);
    expect(targets(open).slice(0, 4)).toEqual([service(0), service(1), helper(1, 0), helper(1, 1)]);
    expect(targets(open)).toHaveLength(15);
  });

  it('keeps a function hidden while its caller is folded, even if it is open itself', () => {
    expect(targets(new Set([entry, helper(0, 0)]))).toHaveLength(5);
    expect(visibleNodes(index, action, new Set([entry]))).toEqual(
      new Set([entry, ...[0, 1, 2, 3, 4].map(service)]),
    );
  });

  it('opens every caller on the way to a hidden function', () => {
    const open = openTo(index, action, new Set([entry]), 'src/big.js#deep');
    expect(visibleNodes(index, action, open).has('src/big.js#deep')).toBe(true);
    expect(open).toEqual(new Set([entry, service(0), helper(0, 0)]));
  });

  it('draws only what is open, and counts the calls behind a folded function', () => {
    const scope = actionScope(index, action, 'runs', new Set([entry, service(0)]));
    expect(scope.nodes).toHaveLength(16);
    const of = (id: string) => scope.nodes.find((item) => item.node.id === id);
    expect(of(service(1))).toMatchObject({ open: false, callees: 10 });
    expect(of(service(0))).toMatchObject({ open: true, callees: 10 });
    expect(of(helper(0, 1))).toMatchObject({ callees: 0 });
  });
});

describe('folding in the store', () => {
  const loaded = async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: longGraph() }));
    store.getState().selectAction(LONG.action);
    return store;
  };
  const at = (store: Awaited<ReturnType<typeof loaded>>) => {
    const { open, step } = store.getState();
    return pathSteps(index, action, open)[step - 1]?.edge.to;
  };

  it('stays on the same call when something before it opens', async () => {
    const store = await loaded();
    store.getState().setStep(3);
    expect(at(store)).toBe(service(2));
    store.getState().toggleNode(service(0));
    expect(store.getState().step).toBe(13);
    expect(at(store)).toBe(service(2));
  });

  it('steps back to the caller when the call it is on folds away', async () => {
    const store = await loaded();
    store.getState().toggleNode(service(1));
    store.getState().setStep(5);
    expect(at(store)).toBe(helper(1, 2));
    store.getState().toggleNode(service(1));
    expect(at(store)).toBe(service(1));
  });

  it('opens one more level at a time, and folds back to where it started', async () => {
    const store = await loaded();
    store.getState().openLevel();
    expect(pathSteps(index, action, store.getState().open)).toHaveLength(55);
    store.getState().openLevel();
    expect(pathSteps(index, action, store.getState().open)).toHaveLength(LONG.steps);
    store.getState().foldAll();
    expect(store.getState().open).toEqual(defaultOpen(index, action));
  });

  it('opens the path to a hidden function that is picked elsewhere', async () => {
    const store = await loaded();
    store.getState().selectNode(helper(3, 4));
    expect(store.getState().selectedNodeId).toBe(helper(3, 4));
    expect(visibleNodes(index, action, store.getState().open).has(helper(3, 4))).toBe(true);
  });

  it('numbers steps for links on the whole path, whatever is folded', async () => {
    const store = await loaded();
    store.getState().setStep(2);
    expect(store.getState().wholeStep()).toBe(13);
    store.getState().goToWholeStep(15);
    expect(at(store)).toBe(helper(1, 1));
    expect(store.getState().wholeStep()).toBe(15);
  });
});
