import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasControls } from '../canvas/controls.tsx';
import { type DrawnEdge, EdgeLayer, type Flight } from '../canvas/edge-layer.tsx';
import { type LoadedLayout, loadLayout } from '../canvas/layout-cache.ts';
import { Legend } from '../canvas/legend.tsx';
import { MergeSwitch } from '../canvas/merge-switch.tsx';
import { NodeCard } from '../canvas/node-card.tsx';
import { nodeState, pathProgress } from '../canvas/path-state.ts';
import { useViewport } from '../canvas/use-viewport.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  const selectedNode = useViewer((state) => state.selectedNodeId);

  const index = load.status === 'ready' ? load.index : undefined;
  const action = index && actionId ? index.actionsById.get(actionId) : undefined;

  type Attempt =
    | { key: string; status: 'ready'; value: LoadedLayout }
    | { key: string; status: 'failed' };
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [retries, setRetries] = useState(0);
  const key = action ? `${action.id}|${merge}#${retries}` : '';
  useEffect(() => {
    if (!index || !action) return;
    let live = true;
    const done = `${action.id}|${merge}#${retries}`;
    loader(index, action, merge).then(
      (value) => live && setAttempt({ key: done, status: 'ready', value }),
      () => live && setAttempt({ key: done, status: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [index, action, loader, merge, retries]);
  const current = attempt && attempt.key === key ? attempt : null;
  const failed = current?.status === 'failed';
  const loaded = current?.status === 'ready' ? current : null;
  const ready = loaded ? loaded.value : null;

  const size = ready ? { width: ready.layout.width, height: ready.layout.height } : null;
  const { paneRef, view, fit, zoomIn, zoomOut, onPointerDown } = useViewport(size);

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
    const edge = pathProgress(index, action, step).currentEdge;
    if (edge)
      setFlight({ key: ++trips.current, edgeId: ready.scope.arrowOf.get(edge.id) ?? edge.id });
  }, [step, actionId, index, action, ready]);
  const landed = useCallback(
    (done: number) => setFlight((current) => (current?.key === done ? null : current)),
    [],
  );

  const progress = index && action ? pathProgress(index, action, step) : null;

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
          Pick an action to light its path.
        </p>
      )}
      {action && !ready && !failed && (
        <p className="absolute inset-0 m-0 grid place-items-center px-6 text-center text-[13px] text-muted">
          Laying out the path…
        </p>
      )}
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
          className="absolute left-0 top-0 origin-top-left"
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
        </div>
      )}
      {action && <CanvasControls onZoomIn={zoomIn} onZoomOut={zoomOut} onFit={fit} />}
      {action && <MergeSwitch />}
      {action && <Legend />}
    </main>
  );
}
