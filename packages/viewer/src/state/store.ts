import type { HostBridge } from '@clario/host-bridge';
import { parseCgraph } from '@clario/schema';
import { createStore } from 'zustand/vanilla';
import type { ArrowMerge } from '../canvas/scope.ts';
import { buildGraphIndex, type GraphIndex } from '../data/graph.ts';
import { describeLoadError, type LoadError } from '../data/load-error.ts';
import { pathSteps } from '../data/steps.ts';
import { nextSpeed } from '../playback/speed.ts';

export type LoadState =
  | { status: 'loading' }
  | { status: 'error'; error: LoadError }
  | { status: 'ready'; index: GraphIndex };

export type InspectorTab = 'step' | 'path';

const MERGE_KEY = 'clario-merge';

function savedMerge(): ArrowMerge {
  try {
    return localStorage.getItem(MERGE_KEY) === 'all' ? 'all' : 'runs';
  } catch {
    return 'runs';
  }
}

export interface ViewerState {
  load: LoadState;
  selectedActionId: string | null;
  /** The path step the timeline is on; 0 is the entry, before any call. */
  step: number;
  speed: number;
  /** Which repeated calls share one arrow on the map. Remembered per browser. */
  merge: ArrowMerge;
  selectedNodeId: string | null;
  playing: boolean;
  /** Bumped when the O key asks for the editor, for the inspector to act on. */
  openEditorRequests: number;
  tab: InspectorTab;
  query: string;
  /** Features the user closed by hand. Search ignores this and shows every match. */
  collapsed: ReadonlySet<string>;
  /** Bumped on each request, so asking twice in a row still moves focus. */
  searchFocusRequests: number;
  loadGraph: (bridge: HostBridge) => Promise<void>;
  selectAction: (id: string | null) => void;
  setStep: (step: number) => void;
  /** A step the user chose: pauses Play, then moves. */
  goToStep: (step: number) => void;
  stepBy: (delta: number) => void;
  /** One tick of Play: the next step, pausing on the last. */
  advance: () => void;
  togglePlay: () => void;
  cycleSpeed: () => void;
  setMerge: (merge: ArrowMerge) => void;
  setTab: (tab: InspectorTab) => void;
  requestOpenEditor: () => void;
  selectNode: (id: string | null) => void;
  setQuery: (query: string) => void;
  toggleFeature: (id: string) => void;
  requestSearchFocus: () => void;
}

function lastStep(state: ViewerState): number {
  const { load, selectedActionId } = state;
  if (load.status !== 'ready' || !selectedActionId) return 0;
  const action = load.index.actionsById.get(selectedActionId);
  return action ? pathSteps(load.index, action).length : 0;
}

export const createViewerStore = () =>
  createStore<ViewerState>()((set, get) => ({
    load: { status: 'loading' },
    selectedActionId: null,
    step: 0,
    speed: 1,
    merge: savedMerge(),
    selectedNodeId: null,
    playing: false,
    openEditorRequests: 0,
    tab: 'step',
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
      set({ selectedActionId: id, step: 0, selectedNodeId: null, playing: false });
    },

    setStep(step) {
      const last = lastStep(get());
      const next = Math.max(0, Math.min(last, Math.trunc(step)));
      set(next === get().step ? {} : { step: next, selectedNodeId: null });
    },

    goToStep(step) {
      set({ playing: false });
      get().setStep(step);
    },

    stepBy(delta) {
      get().goToStep(get().step + delta);
    },

    advance() {
      const { step } = get();
      const last = lastStep(get());
      get().setStep(step + 1);
      if (step + 1 >= last) set({ playing: false });
    },

    togglePlay() {
      const state = get();
      if (state.playing) return set({ playing: false });
      const last = lastStep(state);
      if (last === 0) return;
      if (state.step >= last) get().setStep(0);
      set({ playing: true });
    },

    cycleSpeed: () => set((state) => ({ speed: nextSpeed(state.speed) })),

    setMerge(merge) {
      try {
        localStorage.setItem(MERGE_KEY, merge);
      } catch {
        // Storage can be blocked; the choice then lasts for this page only.
      }
      set({ merge });
    },

    setTab: (tab) => set({ tab }),

    requestOpenEditor: () => set((state) => ({ openEditorRequests: state.openEditorRequests + 1 })),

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
