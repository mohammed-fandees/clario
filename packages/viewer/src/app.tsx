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

function Shell({ bridge }: { bridge: HostBridge }) {
  const load = useViewer((state) => state.load);
  const loadGraph = useViewer((state) => state.loadGraph);
  const reload = useCallback(() => void loadGraph(bridge), [loadGraph, bridge]);

  useEffect(reload, [reload]);

  const ready = load.status === 'ready';
  const hasFeatures = ready && load.index.document.features.length > 0;

  return (
    <div className="grid h-full grid-cols-[248px_minmax(0,1fr)_340px] grid-rows-[48px_minmax(0,1fr)_64px] max-[1100px]:grid-cols-[220px_minmax(0,1fr)_300px] max-[900px]:flex max-[900px]:h-auto max-[900px]:min-h-full max-[900px]:flex-col">
      <TopBar project={ready ? load.index.document.project.name : undefined} />
      {load.status === 'loading' && <LoadingPanel />}
      {load.status === 'error' && <ErrorPanel error={load.error} onRetry={reload} />}
      {ready && !hasFeatures && <EmptyPanel />}
      {ready && hasFeatures && (
        <>
          <Sidebar index={load.index} />
          <Canvas message="Pick an action to light its path." />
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
