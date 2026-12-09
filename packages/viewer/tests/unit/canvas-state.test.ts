import { createMemoryBridge } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { createViewerStore } from '../../src/state/store.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

const LOGIN = 'act:POST /auth/login';
const LOGOUT = 'act:POST /auth/logout';

const loaded = async () => {
  const store = createViewerStore();
  await store.getState().loadGraph(createMemoryBridge({ graph: expressAuthGraph() }));
  return store;
};

describe('path state', () => {
  it('starts at step 0 with no node picked and normal speed', async () => {
    const { step, selectedNodeId, speed } = (await loaded()).getState();
    expect([step, selectedNodeId, speed]).toEqual([0, null, 1]);
  });

  it('moves to a step within the action', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().setStep(3);
    expect(store.getState().step).toBe(3);
  });

  it('clamps the step to the action: its last step and 0', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().setStep(99);
    expect(store.getState().step).toBe(5);
    store.getState().setStep(-2);
    expect(store.getState().step).toBe(0);
  });

  it('stays at 0 when there is no action', async () => {
    const store = await loaded();
    store.getState().setStep(2);
    expect(store.getState().step).toBe(0);
  });

  it('starts a newly chosen action from its entry', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().setStep(4);
    store.getState().selectAction(LOGOUT);
    expect(store.getState().step).toBe(0);
  });

  it('forgets the picked node when the action changes or clears', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().selectNode('pkg:bcrypt#compare');
    expect(store.getState().selectedNodeId).toBe('pkg:bcrypt#compare');
    store.getState().selectAction(LOGOUT);
    expect(store.getState().selectedNodeId).toBeNull();
  });

  it('ignores a node id the map does not have', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().selectNode('nope');
    expect(store.getState().selectedNodeId).toBeNull();
  });

  it('keeps the step when the same action is chosen again', async () => {
    const store = await loaded();
    store.getState().selectAction(LOGIN);
    store.getState().setStep(3);
    store.getState().selectAction(LOGIN);
    expect(store.getState().step).toBe(3);
  });
});
