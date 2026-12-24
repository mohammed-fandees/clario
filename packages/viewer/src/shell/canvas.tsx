import type { CgraphNode } from '@clario/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasControls } from '../canvas/controls.tsx';
import { type DrawnEdge, EdgeLayer, type Flight } from '../canvas/edge-layer.tsx';
import { qualifiedName } from '../canvas/labels.ts';
import { type LoadedLayout, loadLayout } from '../canvas/layout-cache.ts';
import { Legend } from '../canvas/legend.tsx';
import { MergeSwitch } from '../canvas/merge-switch.tsx';
import { EnterButton, FoldButton, NodeCard, SmallerButton } from '../canvas/node-card.tsx';
import { nodeState, pathProgress } from '../canvas/path-state.ts';
import { useViewport } from '../canvas/use-viewport.ts';
import { ViewSwitch } from '../canvas/view-switch.tsx';
import { allOf, OPEN_LIMIT } from '../data/folding.ts';
import { pathSteps } from '../data/steps.ts';
import { pathOf, viewsIn } from '../data/views.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';
import { ProgressBar } from './progress-bar.tsx';

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the start of a path too big to fit goes: near the left, since the rest is to its right. */
const START_ACROSS = 0.15;

interface CanvasProps {
  /** Lays an action out. Only tests swap it. */
  loader?: typeof loadLayout;
}

export function Canvas({ loader = loadLayout }: CanvasProps) {
  const store = useViewerStore();
  const load = useViewer((state) => state.load);
  const actionId = useViewer((state) => state.selectedActionId);
  const step = useViewer((state) => state.step);
  const speed = useViewer((state) => state.speed);
  const merge = useViewer((state) => state.merge);
  const open = useViewer((state) => state.open);
  const selectedNode = useViewer((state) => state.selectedNodeId);

  const index = load.status === 'ready' ? load.index : undefined;
  const viewMode = useViewer((state) => state.viewMode);
  const action = index && pathOf(index, actionId, viewMode);

  type Attempt =
    | { key: string; status: 'ready'; action: string; value: LoadedLayout }
    | { key: string; status: 'failed' };
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [retries, setRetries] = useState(0);
  // Every set of open functions is a new object, which numbers the layouts apart.
  const version = useRef({ open, count: 0 });
  if (version.current.open !== open) {
    version.current = { open, count: version.current.count + 1 };
  }
  const { count } = version.current;
  const key = action ? `${action.id}|${merge}|${count}#${retries}` : '';
  useEffect(() => {
    if (!index || !action) return;
    let live = true;
    const done = `${action.id}|${merge}|${count}#${retries}`;
    loader(index, action, merge, undefined, open).then(
      (value) => live && setAttempt({ key: done, status: 'ready', action: action.id, value }),
      () => live && setAttempt({ key: done, status: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [index, action, loader, merge, open, count, retries]);
  // Folding redraws the same path, so the old drawing stays up until the new one is ready.
  const sameAction = attempt?.status === 'ready' && attempt.action === action?.id;
  const current = attempt && (attempt.key === key || sameAction) ? attempt : null;
  const failed = current?.status === 'failed';
  const loaded = current?.status === 'ready' ? current : null;
  const ready = loaded ? loaded.value : null;

  const holdRef = useRef<string | null>(null);
  const { paneRef, view, gliding, fit, follow, zoomIn, zoomOut, onPointerDown } = useViewport(
    ready?.layout ?? null,
    holdRef,
  );

  const [flight, setFlight] = useState<Flight | null>(null);
  const trips = useRef(0);
  const previous = useRef({ action: actionId, step });
  useEffect(() => {
    const before = previous.current;
    previous.current = { action: actionId, step };
    setFlight(null);
    if (!index || !action || !ready) return;
    if (before.action !== actionId || step !== before.step + 1) return;
    if (prefersReducedMotion()) return;
    const edge = pathProgress(index, action, step, open).currentEdge;
    if (edge)
      setFlight({ key: ++trips.current, edgeId: ready.scope.arrowOf.get(edge.id) ?? edge.id });
  }, [step, actionId, index, action, ready, open]);
  /** Split and combined are two drawings of one action, so each opens at its start. */
  const drawing = `${actionId}|${viewMode}`;
  const followed = useRef({ drawing: '', step: 0 });
  useEffect(() => {
    if (!index || !action || !ready) return;
    const before = followed.current;
    if (before.drawing === drawing && before.step === step) return;
    const box = ready.layout.nodes.get(pathProgress(index, action, step, open).now);
    // Not laid out yet: this runs again when it is.
    if (!box) return;
    followed.current = { drawing, step };
    // A short path is shown whole to begin with; a long one would be too small to read.
    const isSame = before.drawing === drawing;
    const isStart = step === 0 && !isSame;
    if (isStart && pathSteps(index, action).length <= OPEN_LIMIT) return;
    follow(box, isSame, isStart ? START_ACROSS : undefined);
  }, [index, action, drawing, ready, step, open, follow]);
  const landed = useCallback(
    (done: number) => setFlight((current) => (current?.key === done ? null : current)),
    [],
  );

  const progress = index && action ? pathProgress(index, action, step, open) : null;

  const wholeLength = index && action ? pathSteps(index, action).length : 0;
  const isLong = wholeLength > OPEN_LIMIT;
  const shown = index && actionId ? index.pathsById.get(actionId) : undefined;
  const views = index && shown ? viewsIn(index, shown).length : 0;

  let drawn: DrawnEdge[] = [];
  if (ready && progress) {
    const noise = new Set(ready.scope.nodes.filter((n) => n.noise).map((n) => n.node.id));
    drawn = ready.scope.edges.flatMap((edge) => {
      const points = ready.layout.edges.get(edge.id);
      if (!points) return [];
      const members = ready.scope.calls.get(edge.id) ?? [edge.id];
      const reached = members.flatMap((id) => progress.stepOfEdge.get(id) ?? []);
      const at = reached.length > 0 ? Math.min(...reached) : undefined;
      const tone = at === undefined ? 'out' : at <= progress.step ? 'done' : 'ahead';
      return [
        {
          edge,
          points,
          tone,
          toNoise: noise.has(edge.to),
          count: members.length,
        } satisfies DrawnEdge,
      ];
    });
  }

  return (
    <main
      ref={paneRef}
      aria-label="Execution path"
      onPointerDown={onPointerDown}
      className="canvas-grid relative col-start-2 row-start-2 touch-none select-none overflow-hidden bg-bg max-[900px]:h-95"
    >
      {!action && (
        <p className="absolute inset-0 m-0 grid place-items-center px-6 text-center text-[13px] text-muted">
          {selectedNode && index?.nodesById.has(selectedNode)
            ? `No action is known to run ${qualifiedName(index.nodesById.get(selectedNode) as CgraphNode)}.`
            : 'Pick an action to light its path.'}
        </p>
      )}
      {action && !ready && !failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-[13px] text-muted">
          <p className="m-0">Laying out the path…</p>
          <ProgressBar label="Laying out the path" className="appear-late w-40" />
        </div>
      )}
      {ready && attempt?.key !== key && <Drawing />}
      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center">
          <p className="m-0 text-[13px] text-muted">Couldn't lay out this path.</p>
          <button
            type="button"
            onClick={() => setRetries((n) => n + 1)}
            className="cursor-pointer rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] text-text transition-colors duration-(--dur-fast) hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
          >
            Try again
          </button>
        </div>
      )}
      {ready && progress && (
        <div
          data-viewport
          className={`absolute left-0 top-0 origin-top-left ${gliding ? 'transition-transform duration-240 ease-out' : ''}`}
          style={{
            width: ready.layout.width,
            height: ready.layout.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
          }}
        >
          <EdgeLayer
            width={ready.layout.width}
            height={ready.layout.height}
            edges={drawn}
            flight={flight}
            speed={speed}
            onLanded={landed}
          />
          {ready.scope.nodes.map((scoped) => {
            const box = ready.layout.nodes.get(scoped.node.id);
            if (!box) return null;
            return (
              <NodeCard
                key={scoped.node.id}
                scoped={scoped}
                box={box}
                column={ready.layout.columns.get(scoped.node.id) ?? 0}
                state={nodeState({
                  id: scoped.node.id,
                  inAction: scoped.inAction,
                  reached: progress.reached,
                  now: progress.now,
                  selected: selectedNode,
                })}
                step={progress.stepOf.get(scoped.node.id)}
                entryOf={action}
                onSelect={(id) => store.getState().selectNode(id)}
              />
            );
          })}
          {ready.scope.nodes.map(({ node, smaller }) => {
            const box = ready.layout.nodes.get(node.id);
            if (!box || smaller === 0) return null;
            return (
              <SmallerButton
                key={node.id}
                name={node.id === action?.entry ? action.name : qualifiedName(node)}
                count={smaller}
                shown={open.has(allOf(node.id))}
                box={box}
                onToggle={() => {
                  holdRef.current = node.id;
                  store.getState().toggleSmaller(node.id);
                }}
              />
            );
          })}
          {viewMode === 'split' &&
            ready.scope.nodes.map(({ node, inAction }) => {
              const box = ready.layout.nodes.get(node.id);
              const view = index?.viewsByEntry.get(node.id);
              if (!box || !view || !inAction || node.id === action?.entry) return null;
              return (
                <EnterButton
                  key={node.id}
                  name={view.name}
                  steps={view.steps.length}
                  box={box}
                  onEnter={() => store.getState().enterView(node.id)}
                />
              );
            })}
          {isLong &&
            ready.scope.nodes.map(({ node, callees }) => {
              const box = ready.layout.nodes.get(node.id);
              if (!box || callees === 0) return null;
              return (
                <FoldButton
                  key={node.id}
                  name={node.id === action?.entry ? action.name : qualifiedName(node)}
                  callees={callees}
                  open={open.has(node.id)}
                  box={box}
                  onToggle={() => {
                    holdRef.current = node.id;
                    store.getState().toggleNode(node.id);
                  }}
                />
              );
            })}
        </div>
      )}
      {ready && isLong && (
        <PathSize
          shown={progress?.stepEdges.length ?? 0}
          whole={wholeLength}
          onOpenLevel={() => {
            holdRef.current = progress?.now ?? null;
            store.getState().openLevel();
          }}
        />
      )}
      {action && <CanvasControls onZoomIn={zoomIn} onZoomOut={zoomOut} onFit={fit} />}
      {action && (
        <div className="absolute right-3 top-3 flex flex-col items-end gap-2">
          <MergeSwitch />
          {views > 0 && <ViewSwitch count={views} />}
        </div>
      )}
      {action && <Legend />}
    </main>
  );
}

/** Shown only when a drawing takes long enough to wonder about. */
const Drawing = () => (
  <div className="appear-late absolute bottom-3 left-1/2 flex -translate-x-1/2 flex-col gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] text-muted">
    <p role="status" className="m-0">
      Laying out the path…
    </p>
    <ProgressBar label="Laying out the path" />
  </div>
);

const PATH_BUTTON =
  'cursor-pointer rounded-md px-2 py-1 text-muted transition-colors duration-(--dur-fast) enabled:hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--current) disabled:cursor-default disabled:opacity-45';

/** How much of a long path is drawn, and the way to more or less of it. */
function PathSize({
  shown,
  whole,
  onOpenLevel,
}: {
  shown: number;
  whole: number;
  onOpenLevel: () => void;
}) {
  const store = useViewerStore();
  return (
    <div className="absolute left-3 top-3 flex items-center gap-1 rounded-lg border border-line bg-surface p-1 text-[12px]">
      <span className="px-1.5 text-muted">
        {shown} of {whole} steps
      </span>
      <button type="button" disabled={shown >= whole} onClick={onOpenLevel} className={PATH_BUTTON}>
        Open a level
      </button>
      <button type="button" onClick={() => store.getState().foldAll()} className={PATH_BUTTON}>
        Fold
      </button>
    </div>
  );
}
