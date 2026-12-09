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
  selectedActionId: string | null;
  /** The path step the timeline is on; 0 is the entry, before any call. */
  step: number;
  speed: number;
  selectedNodeId: string | null;
  query: string;
  /** Features the user closed by hand. Search ignores this and shows every match. */
  collapsed: ReadonlySet<string>;
  /** Bumped on each request, so asking twice in a row still moves focus. */
  searchFocusRequests: number;
  loadGraph: (bridge: HostBridge) => Promise<void>;
  selectAction: (id: string | null) => void;
  setStep: (step: number) => void;
  selectNode: (id: string | null) => void;
  setQuery: (query: string) => void;
  toggleFeature: (id: string) => void;
  requestSearchFocus: () => void;
}

export const createViewerStore = () =>
  createStore<ViewerState>()((set, get) => ({
    load: { status: 'loading' },
    selectedActionId: null,
    step: 0,
    speed: 1,
    selectedNodeId: null,
    query: '',
    collapsed: new Set(),
    searchFocusRequests: 0,

    async loadGraph(bridge) {
      set({ load: { status: 'loading' } });
      try {
        const parsed = parseCgraph(await bridge.loadGraph());
        if (!parsed.ok) throw { issues: parsed.issues };
        const index = buildGraphIndex(parsed.document);
        const { selectedActionId } = get();
        set({
          load: { status: 'ready', index },
          selectedActionId:
            selectedActionId && index.actionsById.has(selectedActionId) ? selectedActionId : null,
        });
      } catch (cause) {
        set({ load: { status: 'error', error: describeLoadError(cause) } });
      }
    },

    selectAction(id) {
      const { load } = get();
      if (id !== null && (load.status !== 'ready' || !load.index.actionsById.has(id))) return;
      if (id === get().selectedActionId) return;
      set({ selectedActionId: id, step: 0, selectedNodeId: null });
    },

    setStep(step) {
      const { load, selectedActionId } = get();
      const action =
        load.status === 'ready' && selectedActionId
          ? load.index.actionsById.get(selectedActionId)
          : undefined;
      const last = action?.steps.length ?? 0;
      set({ step: Math.max(0, Math.min(last, Math.trunc(step))) });
    },

    selectNode(id) {
      const { load } = get();
      if (id !== null && (load.status !== 'ready' || !load.index.nodesById.has(id))) return;
      set({ selectedNodeId: id });
    },

    setQuery: (query) => set({ query }),

    toggleFeature(id) {
      const collapsed = new Set(get().collapsed);
      if (!collapsed.delete(id)) collapsed.add(id);
      set({ collapsed });
    },

    requestSearchFocus: () =>
      set((state) => ({ searchFocusRequests: state.searchFocusRequests + 1 })),
  }));

export type ViewerStore = ReturnType<typeof createViewerStore>;
