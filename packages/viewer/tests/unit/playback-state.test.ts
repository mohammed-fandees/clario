import { createMemoryBridge } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { createViewerStore } from '../../src/state/store.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

const LOGIN = 'act:POST /auth/login';
const LOGOUT = 'act:POST /auth/logout';

const loaded = async () => {
  const store = createViewerStore();
  await store.getState().loadGraph(createMemoryBridge({ graph: expressAuthGraph() }));
  store.getState().selectAction(LOGIN);
  return store;
};

describe('playback', () => {
  it('starts paused on the Step tab', async () => {
    const { playing, tab } = (await loaded()).getState();
    expect([playing, tab]).toEqual([false, 'step']);
  });

  it('plays and pauses', async () => {
    const store = await loaded();
    store.getState().togglePlay();
    expect(store.getState().playing).toBe(true);
    store.getState().togglePlay();
    expect(store.getState().playing).toBe(false);
  });

  it('does not play without an action', async () => {
    const store = await loaded();
    store.getState().selectAction(null);
    store.getState().togglePlay();
    expect(store.getState().playing).toBe(false);
  });

  it('starts again from the entry when played at the end', async () => {
    const store = await loaded();
    store.getState().setStep(5);
    store.getState().togglePlay();
    expect(store.getState().playing).toBe(true);
    expect(store.getState().step).toBe(0);
  });

  it('advances one step at a time and stops by itself on the last', async () => {
    const store = await loaded();
    store.getState().togglePlay();
    for (let step = 1; step <= 4; step++) {
      store.getState().advance();
      expect(store.getState().step).toBe(step);
      expect(store.getState().playing).toBe(true);
    }
    store.getState().advance();
    expect(store.getState().step).toBe(5);
    expect(store.getState().playing).toBe(false);
  });

  it('steps by hand with Previous and Next, which pauses playback', async () => {
    const store = await loaded();
    store.getState().togglePlay();
    store.getState().stepBy(1);
    expect(store.getState()).toMatchObject({ step: 1, playing: false });
    store.getState().stepBy(1);
    store.getState().stepBy(-1);
    expect(store.getState().step).toBe(1);
  });

  it('stays inside the path when stepping by hand', async () => {
    const store = await loaded();
    store.getState().stepBy(-1);
    expect(store.getState().step).toBe(0);
    store.getState().goToStep(99);
    expect(store.getState().step).toBe(5);
  });

  it('jumps to a step and pauses', async () => {
    const store = await loaded();
    store.getState().togglePlay();
    store.getState().goToStep(3);
    expect(store.getState()).toMatchObject({ step: 3, playing: false });
  });

  it('pauses when another action is chosen', async () => {
    const store = await loaded();
    store.getState().togglePlay();
    store.getState().selectAction(LOGOUT);
    expect(store.getState().playing).toBe(false);
  });

  it('puts the picked node down when the step changes', async () => {
    const store = await loaded();
    store.getState().selectNode('pkg:bcrypt#compare');
    store.getState().stepBy(1);
    expect(store.getState().selectedNodeId).toBeNull();
  });

  it('keeps the picked node when the step stays where it is', async () => {
    const store = await loaded();
    store.getState().selectNode('pkg:bcrypt#compare');
    store.getState().stepBy(-1);
    expect(store.getState().selectedNodeId).toBe('pkg:bcrypt#compare');
  });

  it('cycles the speed', async () => {
    const store = await loaded();
    store.getState().cycleSpeed();
    expect(store.getState().speed).toBe(2);
    store.getState().cycleSpeed();
    store.getState().cycleSpeed();
    expect(store.getState().speed).toBe(1);
  });

  it('switches tab', async () => {
    const store = await loaded();
    store.getState().setTab('path');
    expect(store.getState().tab).toBe('path');
  });
});
