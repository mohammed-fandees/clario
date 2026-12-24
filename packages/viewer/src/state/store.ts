import type { HostBridge, MapStatus } from '@clario/host-bridge';
import { parseCgraph } from '@clario/schema';
import { createStore } from 'zustand/vanilla';
import type { ArrowMerge } from '../canvas/scope.ts';
import { startOf } from '../data/chain.ts';
import {
  allOf,
  defaultOpen,
  isCallShown,
  nextLevel,
  type Open,
  openTo,
  smallerCalls,
  visibleNodes,
} from '../data/folding.ts';
import { buildGraphIndex, type GraphIndex } from '../data/graph.ts';
import { describeLoadError, type LoadError } from '../data/load-error.ts';
import { pathSteps } from '../data/steps.ts';
import { isTrail, pathOf, trailTo, type ViewMode } from '../data/views.ts';
import { nextSpeed } from '../playback/speed.ts';

export type LoadState =
  /** `percent` is how much of the map has arrived, when the host can tell. */
  | { status: 'loading'; percent?: number }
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
  /** A newer map is being loaded while this one stays on screen. */
  refreshing: boolean;
  /** How the map compares with the code; null until the host has said. */
  mapStatus: MapStatus | null;
  /** The action or view whose path is shown. */
  selectedActionId: string | null;
  /** For a view: the paths it was entered through, the action first. */
  trail: readonly string[];
  viewMode: ViewMode;
  /** The path step the timeline is on; 0 is the entry, before any call. */
  step: number;
  speed: number;
  /** Which repeated calls share one arrow on the map. Remembered per browser. */
  merge: ArrowMerge;
  selectedNodeId: string | null;
  /** Functions of the selected action whose calls are shown. */
  open: Open;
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
  /** Asks how the map compares with the code, and takes in a newer map without losing the place. */
  checkMap: (bridge: HostBridge) => Promise<void>;
  /** Shows an action, or a view as reached through `trail`: by default the shortest way there. */
  selectAction: (id: string | null, trail?: readonly string[]) => void;
  /** Goes into the view a node starts, from the path shown now. */
  enterView: (entry: string) => void;
  /** Goes back to a path of the trail, at the step that led out of it. */
  leaveTo: (id: string) => void;
  setViewMode: (mode: ViewMode) => void;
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
  /** Lights the path to a function: on this action if it runs it, else on the shortest that does. */
  openFunction: (id: string) => void;
  setQuery: (query: string) => void;
  toggleFeature: (id: string) => void;
  /** Shows or hides what one function calls. */
  toggleNode: (id: string) => void;
  /** Shows or hides the smaller calls of a function that makes a great many. */
  toggleSmaller: (id: string) => void;
  openLevel: () => void;
  foldAll: () => void;
  /** The current step counted on the whole path, so a link means the same however it is folded. */
  wholeStep: () => number;
  /** Goes to a step of the whole path, opening what hides it. */
  goToWholeStep: (step: number) => void;
  requestSearchFocus: () => void;
}

/** Checking a large map holds the page up, so what it says meanwhile has to be on screen first. */
const nextTask = () => new Promise<void>((done) => setTimeout(done));

function selection(state: ViewerState) {
  const { load, selectedActionId } = state;
  if (load.status !== 'ready' || !selectedActionId) return undefined;
  const action = pathOf(load.index, selectedActionId, state.viewMode);
  return action && { index: load.index, action };
}

function lastStep(state: ViewerState): number {
  const found = selection(state);
  return found ? pathSteps(found.index, found.action, state.open).length : 0;
}

/** One object, so that having no trail is never taken for a change of it. */
const NO_TRAIL: readonly string[] = [];

/** `trail` when it still leads to a path, else the shortest way there. */
function validTrail(
  index: GraphIndex,
  id: string,
  trail: readonly string[],
  root: string | null | undefined = trail[0],
): readonly string[] {
  if (index.actionsById.has(id)) return NO_TRAIL;
  return isTrail(index, trail, id) ? trail : trailTo(index, id, root);
}

const NOTHING_OPEN: Open = new Set();

/** The state after a change of what is open: still on the same call, or on the last one before it that shows. */
function reopened(state: ViewerState, open: Open): Partial<ViewerState> {
  const found = selection(state);
  if (!found) return {};
  const { index, action } = found;
  const current = pathSteps(index, action, state.open)[state.step - 1]?.edge.id;
  const stepOf = new Map(
    pathSteps(index, action, open).flatMap((step, i) =>
      step.edges.map((edge) => [edge.id, i + 1] as const),
    ),
  );
  let step = 0;
  if (current !== undefined) {
    for (const { edge } of action.steps) {
      step = stepOf.get(edge) ?? step;
      if (edge === current) break;
    }
  }
  const { selectedNodeId } = state;
  const lost =
    selectedNodeId !== null &&
    action.nodes.includes(selectedNodeId) &&
    !visibleNodes(index, action, open).has(selectedNodeId);
  return { open, step, ...(lost ? { selectedNodeId: null } : {}) };
}

export const createViewerStore = () =>
  createStore<ViewerState>()((set, get) => ({
    load: { status: 'loading' },
    refreshing: false,
    mapStatus: null,
    selectedActionId: null,
    trail: NO_TRAIL,
    viewMode: 'split',
    step: 0,
    speed: 1,
    merge: savedMerge(),
    selectedNodeId: null,
    open: NOTHING_OPEN,
    playing: false,
    openEditorRequests: 0,
    tab: 'step',
    query: '',
    collapsed: new Set(),
    searchFocusRequests: 0,

    async loadGraph(bridge) {
      set({ load: { status: 'loading' } });
      try {
        const raw = await bridge.loadGraph((share) => {
          const { load } = get();
          const percent = Math.floor(share * 100);
          if (load.status === 'loading' && load.percent !== percent) {
            set({ load: { status: 'loading', percent } });
          }
        });
        await nextTask();
        const parsed = parseCgraph(raw);
        if (!parsed.ok) throw { issues: parsed.issues };
        const index = buildGraphIndex(parsed.document);
        const { selectedActionId, trail, viewMode } = get();
        const action = pathOf(index, selectedActionId, viewMode);
        set({
          load: { status: 'ready', index },
          selectedActionId: action?.id ?? null,
          trail: action ? validTrail(index, action.id, trail) : NO_TRAIL,
          open: action ? defaultOpen(index, action) : NOTHING_OPEN,
        });
      } catch (cause) {
        set({ load: { status: 'error', error: describeLoadError(cause) } });
      }
    },

    async checkMap(bridge) {
      // A host that can't tell, or a map still being written, leaves things as they are.
      const status = await bridge.mapStatus().catch(() => null);
      if (!status) return;
      const { mapStatus, load } = get();
      if (!mapStatus || mapStatus.version === status.version || load.status !== 'ready') {
        set({ mapStatus: status });
        return;
      }
      set({ refreshing: true });
      const parsed = await bridge
        .loadGraph()
        .then(parseCgraph)
        .catch(() => null)
        .finally(() => set({ refreshing: false }));
      if (!parsed?.ok) return;
      const index = buildGraphIndex(parsed.document);
      const { selectedActionId, selectedNodeId, trail, viewMode } = get();
      const step = get().wholeStep();
      const action = pathOf(index, selectedActionId, viewMode);
      set({
        trail: action ? validTrail(index, action.id, trail) : NO_TRAIL,
        load: { status: 'ready', index },
        mapStatus: status,
        selectedActionId: action?.id ?? null,
        open: action ? defaultOpen(index, action) : NOTHING_OPEN,
        step: 0,
        playing: false,
        selectedNodeId: null,
      });
      if (action) get().goToWholeStep(step);
      if (selectedNodeId) get().selectNode(selectedNodeId);
    },

    selectAction(id, trail) {
      const { load, viewMode, selectedActionId } = get();
      if (id !== null && (load.status !== 'ready' || !load.index.pathsById.has(id))) return;
      if (id === selectedActionId && !trail) return;
      const index = load.status === 'ready' ? load.index : undefined;
      const action = index && pathOf(index, id, viewMode);
      const root = get().trail[0] ?? selectedActionId;
      set({
        selectedActionId: id,
        trail: index && action ? validTrail(index, action.id, trail ?? [], root) : NO_TRAIL,
        step: 0,
        selectedNodeId: null,
        playing: false,
        open: index && action ? defaultOpen(index, action) : NOTHING_OPEN,
      });
    },

    enterView(entry) {
      const { load, selectedActionId, trail } = get();
      const view = load.status === 'ready' ? load.index.viewsByEntry.get(entry) : undefined;
      if (!view || !selectedActionId || view.id === selectedActionId) return;
      // Views can lead back into each other; coming round again is a way back, not further in.
      const at = trail.indexOf(view.id);
      if (at >= 0) get().selectAction(view.id, trail.slice(0, at));
      else get().selectAction(view.id, [...trail, selectedActionId]);
    },

    leaveTo(id) {
      const { load, trail, selectedActionId } = get();
      const at = trail.indexOf(id);
      if (at < 0 || load.status !== 'ready') return;
      const { index } = load;
      const next = index.pathsById.get(trail[at + 1] ?? selectedActionId ?? '');
      get().selectAction(id, trail.slice(0, at));
      const found = selection(get());
      if (!found || !next) return;
      const steps = pathSteps(found.index, found.action);
      get().goToWholeStep(steps.findIndex((step) => step.edge.to === next.entry) + 1);
    },

    setViewMode(viewMode) {
      const before = selection(get());
      if (viewMode === get().viewMode) return;
      const current = before
        ? pathSteps(before.index, before.action, get().open)[get().step - 1]?.edge.id
        : undefined;
      set({ viewMode, playing: false, selectedNodeId: null });
      const after = selection(get());
      if (!before || !after) return;
      set({ open: defaultOpen(after.index, after.action), step: 0 });
      // The same call, or for one that is inside a view now, the last step before it that shows.
      const steps = pathSteps(after.index, after.action);
      const stepOf = new Map(
        steps.flatMap((step, i) => step.edges.map((edge) => [edge.id, i + 1] as const)),
      );
      let at = 0;
      for (const { edge } of current === undefined ? [] : before.action.steps) {
        at = stepOf.get(edge) ?? at;
        if (edge === current) break;
      }
      get().goToWholeStep(at);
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
      const found = selection(get());
      if (id !== null && found?.action.nodes.includes(id)) {
        const { open } = get();
        if (!visibleNodes(found.index, found.action, open).has(id)) {
          set(reopened(get(), openTo(found.index, found.action, open, id)));
        }
      }
      set({ selectedNodeId: id });
    },

    openFunction(id) {
      const { load, selectedActionId } = get();
      if (load.status !== 'ready' || !load.index.nodesById.has(id)) return;
      const { index } = load;
      const running = index.pathsByNode.get(id) ?? [];
      const isShown = selection(get())?.action.nodes.includes(id) ?? false;
      const actionId =
        selectedActionId && isShown
          ? selectedActionId
          : running.reduce<string | undefined>((best, candidate) => {
              const length = (key: string) => index.pathsById.get(key)?.steps.length ?? 0;
              return best === undefined || length(candidate) < length(best) ? candidate : best;
            }, undefined);
      set({ tab: 'step' });
      const action = pathOf(index, actionId ?? null, get().viewMode);
      if (!action) return get().selectNode(id);
      if (action.id !== selectedActionId) get().selectAction(action.id, undefined);
      const at = pathSteps(index, action).findIndex((step) => step.edge.to === id);
      get().goToWholeStep(id === startOf(index, action) ? 0 : at + 1);
      set({ selectedNodeId: null });
    },

    setQuery: (query) => set({ query }),

    toggleFeature(id) {
      const collapsed = new Set(get().collapsed);
      if (!collapsed.delete(id)) collapsed.add(id);
      set({ collapsed });
    },

    toggleNode(id) {
      const open = new Set(get().open);
      if (!open.delete(id)) open.add(id);
      set(reopened(get(), open));
    },

    toggleSmaller(id) {
      const open = new Set(get().open);
      if (!open.delete(allOf(id))) open.add(allOf(id));
      set(reopened(get(), open));
    },

    openLevel() {
      const found = selection(get());
      if (found) set(reopened(get(), nextLevel(found.index, found.action, get().open)));
    },

    foldAll() {
      const found = selection(get());
      if (found) set(reopened(get(), defaultOpen(found.index, found.action)));
    },

    wholeStep() {
      const { open, step } = get();
      const found = selection(get());
      if (!found || step === 0) return 0;
      const current = pathSteps(found.index, found.action, open)[step - 1]?.edge;
      return (
        pathSteps(found.index, found.action).findIndex((item) =>
          item.edges.some((edge) => edge.id === current?.id),
        ) + 1
      );
    },

    goToWholeStep(step) {
      const found = selection(get());
      if (!found) return;
      const { index, action } = found;
      const whole = pathSteps(index, action);
      const target = whole[Math.min(step, whole.length) - 1]?.edge;
      if (!target) return get().goToStep(0);
      let { open } = get();
      if (
        !visibleNodes(index, action, open).has(target.from) ||
        !isCallShown(index, action, open, target)
      ) {
        const kept = smallerCalls(index, action).get(target.from)?.has(target.to);
        open = new Set([
          ...openTo(index, action, open, target.from),
          target.from,
          ...(kept ? [allOf(target.from)] : []),
        ]);
      }
      const at = pathSteps(index, action, open).findIndex((item) =>
        item.edges.some((edge) => edge.id === target.id),
      );
      set({ open, step: at + 1, playing: false, selectedNodeId: null });
    },

    requestSearchFocus: () =>
      set((state) => ({ searchFocusRequests: state.searchFocusRequests + 1 })),
  }));

export type ViewerStore = ReturnType<typeof createViewerStore>;
