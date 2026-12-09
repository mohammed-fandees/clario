import type { HostBridge } from '@clario/host-bridge';
import { parseCgraph } from '@clario/schema';
import { createStore } from 'zustand/vanilla';
import { buildGraphIndex, type GraphIndex } from '../data/graph.ts';
import { describeLoadError, type LoadError } from '../data/load-error.ts';

export type LoadState =
  | { status: 'loading' }
  | { status: 'error'; error: LoadError }
  | { status: 'ready'; index: GraphIndex };

export interface ViewerState {
  load: LoadState;
  loadGraph: (bridge: HostBridge) => Promise<void>;
}

export const createViewerStore = () =>
  createStore<ViewerState>()((set) => ({
    load: { status: 'loading' },

    async loadGraph(bridge) {
      set({ load: { status: 'loading' } });
      try {
        const parsed = parseCgraph(await bridge.loadGraph());
        if (!parsed.ok) throw { issues: parsed.issues };
        set({ load: { status: 'ready', index: buildGraphIndex(parsed.document) } });
      } catch (cause) {
        set({ load: { status: 'error', error: describeLoadError(cause) } });
      }
    },
  }));

export type ViewerStore = ReturnType<typeof createViewerStore>;
