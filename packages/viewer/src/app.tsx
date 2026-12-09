import type { HostBridge } from '@clario/host-bridge';
import { useCallback, useEffect, useState } from 'react';
import { BridgeProvider } from './host/bridge-context.tsx';
import { Canvas } from './shell/canvas.tsx';
import { Inspector } from './shell/inspector.tsx';
import { Sidebar } from './shell/sidebar.tsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from './shell/status-panel.tsx';
import { Timeline } from './shell/timeline.tsx';
import { TopBar } from './shell/top-bar.tsx';
import { StoreProvider, useViewer } from './state/context.tsx';
import { createViewerStore } from './state/store.ts';
import { useShortcuts } from './state/use-shortcuts.ts';
import { useUrlSync } from './state/use-url-sync.ts';

function Shell({ bridge }: { bridge: HostBridge }) {
  const load = useViewer((state) => state.load);
  const loadGraph = useViewer((state) => state.loadGraph);
  const reload = useCallback(() => void loadGraph(bridge), [loadGraph, bridge]);

  useEffect(reload, [reload]);
  useShortcuts();
  useUrlSync();

  const ready = load.status === 'ready';
  const hasFeatures = ready && load.index.document.features.length > 0;
  const selected = useViewer((state) => state.selectedActionId);
  const action = ready && selected ? load.index.actionsById.get(selected) : undefined;
  const feature = action && ready ? load.index.featuresById.get(action.feature) : undefined;

  return (
    <div className="grid h-full grid-cols-[248px_minmax(0,1fr)_340px] grid-rows-[48px_minmax(0,1fr)_64px] max-[1100px]:grid-cols-[220px_minmax(0,1fr)_300px] max-[900px]:flex max-[900px]:h-auto max-[900px]:min-h-full max-[900px]:flex-col">
      <TopBar
        project={ready ? load.index.document.project.name : undefined}
        feature={feature?.name}
        action={action?.name}
      />
      {load.status === 'loading' && <LoadingPanel />}
      {load.status === 'error' && <ErrorPanel error={load.error} onRetry={reload} />}
      {ready && !hasFeatures && <EmptyPanel />}
      {ready && hasFeatures && (
        <>
          <Sidebar index={load.index} />
          <Canvas
            action={
              action && {
                name: action.name,
                steps: action.steps.length,
                functions: action.nodes.length,
              }
            }
          />
          <Timeline />
          <Inspector message="Pick an action to inspect each step: what it received, what it calls, and its code." />
        </>
      )}
    </div>
  );
}

export function App({ bridge }: { bridge: HostBridge }) {
  const [store] = useState(createViewerStore);

  return (
    <BridgeProvider bridge={bridge}>
      <StoreProvider store={store}>
        <Shell bridge={bridge} />
      </StoreProvider>
    </BridgeProvider>
  );
}
