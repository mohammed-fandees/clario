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
  query: string;
  /** Features the user closed by hand. Search ignores this and shows every match. */
  collapsed: ReadonlySet<string>;
  /** Bumped on each request, so asking twice in a row still moves focus. */
  searchFocusRequests: number;
  loadGraph: (bridge: HostBridge) => Promise<void>;
  selectAction: (id: string | null) => void;
  setQuery: (query: string) => void;
  toggleFeature: (id: string) => void;
  requestSearchFocus: () => void;
}

export const createViewerStore = () =>
  createStore<ViewerState>()((set, get) => ({
    load: { status: 'loading' },
    selectedActionId: null,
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
      set({ selectedActionId: id });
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
