import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasControls } from '../canvas/controls.tsx';
import { type DrawnEdge, EdgeLayer, type Flight } from '../canvas/edge-layer.tsx';
import { type LoadedLayout, loadLayout } from '../canvas/layout-cache.ts';
import { Legend } from '../canvas/legend.tsx';
import { NodeCard } from '../canvas/node-card.tsx';
import { nodeState, pathProgress } from '../canvas/path-state.ts';
import { useViewport } from '../canvas/use-viewport.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Canvas() {
  const store = useViewerStore();
  const load = useViewer((state) => state.load);
  const actionId = useViewer((state) => state.selectedActionId);
  const step = useViewer((state) => state.step);
  const speed = useViewer((state) => state.speed);
  const selectedNode = useViewer((state) => state.selectedNodeId);

  const index = load.status === 'ready' ? load.index : undefined;
  const action = index && actionId ? index.actionsById.get(actionId) : undefined;

  const [loaded, setLoaded] = useState<{ key: string; value: LoadedLayout } | null>(null);
  const key = action ? `${action.id}` : '';
  useEffect(() => {
    if (!index || !action) return;
    let live = true;
    void loadLayout(index, action).then((value) => {
      if (live) setLoaded({ key: `${action.id}`, value });
    });
    return () => {
      live = false;
    };
  }, [index, action]);
  const ready = loaded && loaded.key === key ? loaded.value : null;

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
    if (edge) setFlight({ key: ++trips.current, edgeId: edge.id });
  }, [step, actionId, index, action, ready]);
  const landed = useCallback(
    (done: number) => setFlight((current) => (current?.key === done ? null : current)),
    [],
  );

  const progress = index && action ? pathProgress(index, action, step) : null;

  let drawn: DrawnEdge[] = [];
  if (ready && progress) {
    const order = new Map(progress.stepEdges.map((edge, i) => [edge.id, i]));
    const noise = new Set(ready.scope.nodes.filter((n) => n.noise).map((n) => n.node.id));
    drawn = ready.scope.edges.flatMap((edge) => {
      const points = ready.layout.edges.get(edge.id);
      if (!points) return [];
      const at = order.get(edge.id);
      const tone = at === undefined ? 'out' : at < progress.step ? 'done' : 'ahead';
      return [{ edge, points, tone, toNoise: noise.has(edge.to) } satisfies DrawnEdge];
    });
  }

  return (
    <main
      ref={paneRef}
      aria-label="Execution path"
      onPointerDown={onPointerDown}
      className="canvas-grid relative col-start-2 row-start-2 touch-none select-none overflow-hidden bg-bg max-[900px]:h-[380px]"
    >
      {!action && (
        <p className="absolute inset-0 m-0 grid place-items-center px-6 text-center text-[13px] text-muted">
          Pick an action to light its path.
        </p>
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
      {action && <Legend />}
    </main>
  );
}
