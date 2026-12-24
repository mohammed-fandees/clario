import { createMemoryBridge } from '@clario/host-bridge';
import type { CgraphAction } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { actionScope } from '../../src/canvas/scope.ts';
import { searchFunctions } from '../../src/data/function-search.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { isTrail, pathOf, trailTo, viewsIn } from '../../src/data/views.ts';
import { createViewerStore } from '../../src/state/store.ts';
import { modeFromSearch, searchWithViews, trailFromSearch } from '../../src/state/url.ts';
import { VIEWS, viewsGraph } from '../fixtures/graphs.ts';

const { home, about, panel, sheet, node } = VIEWS;
const index = buildGraphIndex(viewsGraph());
const path = (id: string, mode: 'split' | 'combined' = 'split') =>
  pathOf(index, id, mode) as CgraphAction;
const names = (ids: readonly string[]) => ids.map((id) => id.slice(id.indexOf('#') + 1));

describe('paths with views', () => {
  it('lists the views a path leads into, and not the one it is', () => {
    expect(viewsIn(index, path(home)).map((view) => view.id)).toEqual([panel]);
    expect(viewsIn(index, path(panel)).map((view) => view.id)).toEqual([sheet]);
  });

  it('puts all of them in place when combined, as the same object each time', () => {
    const whole = path(home, 'combined');
    expect(names(whole.nodes)).toEqual([
      'Home',
      'Panel',
      'Sheet',
      'list',
      'load',
      'save',
      'submit',
    ]);
    expect(whole.steps).toHaveLength(7);
    expect(path(home, 'combined')).toBe(whole);
  });

  it('finds the shortest way to a view, from the action asked for when it leads there', () => {
    expect(trailTo(index, sheet)).toEqual([home, panel]);
    expect(trailTo(index, sheet, about)).toEqual([about, panel]);
    expect(trailTo(index, home)).toEqual([]);
    expect(trailTo(index, 'view:gone')).toEqual([]);
  });

  it('tells a way that leads there from one that does not', () => {
    expect(isTrail(index, [about, panel], sheet)).toBe(true);
    expect(isTrail(index, [about], sheet)).toBe(false);
    expect(isTrail(index, [], sheet)).toBe(false);
    expect(isTrail(index, [panel], sheet)).toBe(false);
  });

  it('draws a view as one card, without what it calls', () => {
    const drawn = (mode: 'split' | 'combined') =>
      names(actionScope(index, path(home, mode)).nodes.map((item) => item.node.id)).sort();
    expect(drawn('split')).toEqual(['Home', 'Panel', 'load', 'save']);
    expect(drawn('combined')).toEqual(['Home', 'Panel', 'Sheet', 'list', 'load', 'save', 'submit']);
  });

  it('counts the actions that run a function through its views', () => {
    expect(index.actionsByNode.get(node('submit'))).toEqual([home, about]);
    expect(searchFunctions(index, 'submit').items[0]?.reach).toBe('2 actions');
  });
});

describe('walking views', () => {
  const loaded = async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: viewsGraph() }));
    return store;
  };

  it('goes in from the path shown, and back to the step that led there', async () => {
    const store = await loaded();
    store.getState().selectAction(about);
    store.getState().enterView(node('Panel'));
    store.getState().enterView(node('Sheet'));
    expect(store.getState()).toMatchObject({
      selectedActionId: sheet,
      trail: [about, panel],
      step: 0,
    });
    store.getState().leaveTo(panel);
    expect(store.getState()).toMatchObject({ selectedActionId: panel, trail: [about], step: 2 });
    store.getState().leaveTo(about);
    expect(store.getState()).toMatchObject({ selectedActionId: about, trail: [], step: 1 });
  });

  it('goes back up when a view leads into one it was entered through', async () => {
    const store = await loaded();
    store.getState().selectAction(sheet, [home, panel]);
    store.getState().enterView(node('Panel'));
    expect(store.getState()).toMatchObject({ selectedActionId: panel, trail: [home] });
  });

  it('keeps the call it is on between split and combined, or the view that holds it', async () => {
    const store = await loaded();
    store.getState().selectAction(home);
    store.getState().goToStep(3);
    store.getState().setViewMode('combined');
    expect(store.getState().step).toBe(7);
    store.getState().goToStep(5);
    store.getState().setViewMode('split');
    expect(store.getState().step).toBe(2);
  });

  it('opens a function in the view that holds it, from the action shown', async () => {
    const store = await loaded();
    store.getState().selectAction(about);
    store.getState().openFunction(node('submit'));
    expect(store.getState()).toMatchObject({
      selectedActionId: sheet,
      trail: [about, panel],
      step: 1,
    });
  });

  it('stays on a combined path that already shows the function', async () => {
    const store = await loaded();
    store.getState().selectAction(about);
    store.getState().setViewMode('combined');
    store.getState().openFunction(node('submit'));
    expect(store.getState()).toMatchObject({ selectedActionId: about, step: 4 });
  });

  it('mends a trail that leads nowhere, and ignores a view that is not there', async () => {
    const store = await loaded();
    store.getState().selectAction(sheet, ['act:gone']);
    expect(store.getState().trail).toEqual([home, panel]);
    store.getState().selectAction('view:gone');
    expect(store.getState().selectedActionId).toBe(sheet);
  });
});

describe('views in the address', () => {
  it('come back as they were written, and leave no trace when there is nothing to say', () => {
    const search = searchWithViews('?a=view%3ASheet&x=1', [about, panel], 'combined');
    expect(trailFromSearch(search)).toEqual([about, panel]);
    expect(modeFromSearch(search)).toBe('combined');
    expect(searchWithViews(search, [], 'split')).toBe('?a=view%3ASheet&x=1');
  });
});
