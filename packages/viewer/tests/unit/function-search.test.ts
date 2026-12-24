import { createMemoryBridge } from '@clario/host-bridge';
import type { CgraphNode } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { searchFunctions } from '../../src/data/function-search.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { createViewerStore } from '../../src/state/store.ts';
import { expressAuthGraph, LONG, longGraph, unguardedGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const names = (query: string) => searchFunctions(index, query).items.map((item) => item.name);

describe('searchFunctions', () => {
  it('finds a function by part of its name, in any case', () => {
    expect(names('findby')).toEqual(['findByEmail']);
  });

  it('finds a method by its class', () => {
    expect(names('authservice')).toEqual(['AuthService.login', 'AuthService.logout']);
  });

  it('finds the functions of a file, after those with the name', () => {
    expect(names('token.js')).toEqual(['signToken', 'verifyToken']);
  });

  it('puts the exact name first, then names that start with the words', () => {
    const doc = expressAuthGraph();
    const template = doc.nodes.find((node) => node.name === 'signToken') as CgraphNode;
    for (const name of ['relog', 'logAll']) {
      doc.nodes.push({ ...template, id: `src/lib/token.js#${name}`, name });
    }
    const found = searchFunctions(buildGraphIndex(doc), 'log').items.map((item) => item.name);
    expect(found.slice(0, 2)).toEqual(['log', 'logAll']);
    expect(found).toContain('relog');
  });

  it('leaves out packages, callbacks without a name and top-level code', () => {
    expect(names('compare')).toEqual([]);
    expect(names('router.post')).toEqual([]);
    expect(names('<module>')).toEqual([]);
  });

  it('waits for two letters, since one matches nearly everything', () => {
    expect(names('f')).toEqual([]);
    expect(names(' ')).toEqual([]);
  });

  it('says how many there are when it lists only some', () => {
    const long = buildGraphIndex(longGraph());
    const { items, total } = searchFunctions(long, 'helper', 20);
    expect(items).toHaveLength(20);
    expect(total).toBe(50);
  });

  it('says what runs each one', () => {
    const unguarded = buildGraphIndex(unguardedGraph());
    const of = (query: string) => searchFunctions(unguarded, query).items[0]?.reach;
    expect(of('findByEmail')).toBe('1 action');
    expect(of('log')).toBe('noise');
    expect(of('verifyToken')).toBe('no known action');
  });
});

describe('opening a function from the search', () => {
  const loaded = async (graph = expressAuthGraph()) => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph }));
    return store;
  };

  it('opens the action that runs it, at the step that reaches it', async () => {
    const store = await loaded();
    store.getState().openFunction('src/lib/token.js#signToken');
    expect(store.getState().selectedActionId).toBe('act:POST /auth/login');
    expect(store.getState().step).toBe(4);
  });

  it('unfolds what hides it', async () => {
    const store = await loaded(longGraph());
    store.getState().openFunction(LONG.helper(2, 3));
    expect(store.getState().open.has(LONG.service(2))).toBe(true);
    expect(store.getState().wholeStep()).toBe(28);
  });

  it('stays on the current action when that one runs it too', async () => {
    const doc = expressAuthGraph();
    const login = doc.actions[0];
    if (!login) throw new Error('fixture changed');
    doc.actions.push({ ...login, id: 'act:short', name: 'short', steps: login.steps.slice(0, 2) });
    const store = createViewerStore();
    const wider = buildGraphIndex(doc);
    store.setState({ load: { status: 'ready', index: wider } });
    const find = 'src/repo/users.js#findByEmail';
    store.getState().openFunction(find);
    expect(store.getState().selectedActionId).toBe('act:short');
    store.getState().selectAction('act:POST /auth/login');
    store.getState().openFunction(find);
    expect(store.getState().selectedActionId).toBe('act:POST /auth/login');
  });

  it('opens a middleware at the start of the path it is on', async () => {
    const store = await loaded();
    store.getState().openFunction('src/middleware/session.js#requireUser');
    expect(store.getState().selectedActionId).toBe('act:POST /auth/logout');
    expect(store.getState().step).toBe(0);
  });

  it('shows a function no action runs without an action', async () => {
    const store = await loaded(unguardedGraph());
    store.getState().openFunction('src/lib/token.js#verifyToken');
    expect(store.getState().selectedActionId).toBeNull();
    expect(store.getState().selectedNodeId).toBe('src/lib/token.js#verifyToken');
  });
});
