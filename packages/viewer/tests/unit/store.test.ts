import { createMemoryBridge, HostBridgeError } from '@clario/host-bridge';
import { describe, expect, it } from 'vitest';
import { createViewerStore } from '../../src/state/store.ts';
import { emptyGraph, loginGraph } from '../fixtures/graphs.ts';

describe('viewer store', () => {
  it('merges calls that follow each other until told otherwise', () => {
    expect(createViewerStore().getState().merge).toBe('runs');
  });

  it('switches how repeated calls are merged', () => {
    const store = createViewerStore();
    store.getState().setMerge('all');
    expect(store.getState().merge).toBe('all');
  });

  it('starts loading', () => {
    expect(createViewerStore().getState().load.status).toBe('loading');
  });

  it('becomes ready with an index once the graph validates', async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: loginGraph() }));
    const { load } = store.getState();
    expect(load.status).toBe('ready');
    if (load.status === 'ready') expect(load.index.document.project.name).toBe('shop-api');
  });

  it('accepts a map with no features', async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: emptyGraph() }));
    expect(store.getState().load.status).toBe('ready');
  });

  it('reports schema problems', async () => {
    const store = createViewerStore();
    await store.getState().loadGraph(createMemoryBridge({ graph: { format: 'cgraph' } }));
    const { load } = store.getState();
    expect(load.status).toBe('error');
    if (load.status === 'error') expect(load.error.kind).toBe('version');
  });

  it('reports a bridge failure', async () => {
    const store = createViewerStore();
    await store.getState().loadGraph({
      loadGraph: async () => {
        throw new HostBridgeError('unavailable', 'down');
      },
      readSource: async () => {
        throw new Error('unused');
      },
      openInEditor: async () => {},
      mapStatus: () => Promise.reject(new Error('offline')),
    });
    const { load } = store.getState();
    expect(load.status === 'error' && load.error.kind).toBe('unreachable');
  });

  it('goes back to loading when asked to reload', async () => {
    const store = createViewerStore();
    const bridge = createMemoryBridge({ graph: loginGraph() });
    await store.getState().loadGraph(bridge);
    const pending = store.getState().loadGraph(bridge);
    expect(store.getState().load.status).toBe('loading');
    await pending;
  });
});
