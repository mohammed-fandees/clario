import { createMemoryBridge } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { createViewerStore } from '../../src/state/store.ts';
import { multiFeatureGraph } from '../fixtures/graphs.ts';

const loaded = async () => {
  const store = createViewerStore();
  await store.getState().loadGraph(createMemoryBridge({ graph: multiFeatureGraph() }));
  return store;
};

describe('selection state', () => {
  it('starts with nothing selected, no query and every feature open', async () => {
    const { selectedActionId, query, collapsed } = (await loaded()).getState();
    expect([selectedActionId, query, collapsed.size]).toEqual([null, '', 0]);
  });

  it('selects an action that exists', async () => {
    const store = await loaded();
    store.getState().selectAction('act:GET /orders');
    expect(store.getState().selectedActionId).toBe('act:GET /orders');
  });

  it('ignores an action id the map does not have', async () => {
    const store = await loaded();
    store.getState().selectAction('act:nope');
    expect(store.getState().selectedActionId).toBeNull();
  });

  it('clears the selection', async () => {
    const store = await loaded();
    store.getState().selectAction('act:GET /orders');
    store.getState().selectAction(null);
    expect(store.getState().selectedActionId).toBeNull();
  });

  it('collapses and reopens a feature', async () => {
    const store = await loaded();
    store.getState().toggleFeature('feat:auth');
    expect(store.getState().collapsed.has('feat:auth')).toBe(true);
    store.getState().toggleFeature('feat:auth');
    expect(store.getState().collapsed.has('feat:auth')).toBe(false);
  });

  it('keeps the query as typed', async () => {
    const store = await loaded();
    store.getState().setQuery('Log');
    expect(store.getState().query).toBe('Log');
  });

  it('counts each request to focus search, so repeats still fire', async () => {
    const store = await loaded();
    const before = store.getState().searchFocusRequests;
    store.getState().requestSearchFocus();
    store.getState().requestSearchFocus();
    expect(store.getState().searchFocusRequests).toBe(before + 2);
  });

  it('drops the selection when the map reloads without that action', async () => {
    const store = await loaded();
    store.getState().selectAction('act:GET /orders');
    const smaller = multiFeatureGraph();
    smaller.actions = smaller.actions.filter((a) => a.id !== 'act:GET /orders');
    smaller.features = smaller.features.map((f) => ({
      ...f,
      actions: f.actions.filter((id) => id !== 'act:GET /orders'),
    }));
    smaller.stats = { ...smaller.stats, actions: smaller.actions.length };
    await store.getState().loadGraph(createMemoryBridge({ graph: smaller }));
    expect(store.getState().selectedActionId).toBeNull();
  });
});
