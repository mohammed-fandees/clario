import type { HostBridge } from '@clario/host-bridge';
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { BridgeProvider } from './host/bridge-context.tsx';
import { Canvas } from './shell/canvas.tsx';
import { Inspector } from './shell/inspector.tsx';
import { PanelHandle } from './shell/panel-handle.tsx';
import { ProgressBar } from './shell/progress-bar.tsx';
import { Sidebar } from './shell/sidebar.tsx';
import { EmptyPanel, ErrorPanel, LoadingPanel } from './shell/status-panel.tsx';
import { Timeline } from './shell/timeline.tsx';
import { TopBar } from './shell/top-bar.tsx';
import { StoreProvider, useViewer } from './state/context.tsx';
import { createViewerStore } from './state/store.ts';
import { useMapStatus } from './state/use-map-status.ts';
import { type Panel, usePanelWidths } from './state/use-panel-widths.ts';
import { usePlayback } from './state/use-playback.ts';
import { useShortcuts } from './state/use-shortcuts.ts';
import { useUrlSync } from './state/use-url-sync.ts';

function Shell({ bridge }: { bridge: HostBridge }) {
  const load = useViewer((state) => state.load);
  const refreshing = useViewer((state) => state.refreshing);
  const loadGraph = useViewer((state) => state.loadGraph);
  const reload = useCallback(() => void loadGraph(bridge), [loadGraph, bridge]);

  useEffect(reload, [reload]);
  useMapStatus(bridge);
  useShortcuts();
  useUrlSync();
  usePlayback();

  const { widths, max, resize, reset } = usePanelWidths();
  const handle = (panel: Panel) => (
    <PanelHandle
      panel={panel}
      width={widths[panel]}
      max={max[panel]}
      onResize={(width) => resize(panel, width)}
      onReset={() => reset(panel)}
    />
  );

  const ready = load.status === 'ready';
  const hasFeatures = ready && load.index.document.features.length > 0;
  const selected = useViewer((state) => state.selectedActionId);
  const trail = useViewer((state) => state.trail);
  const leaveTo = useViewer((state) => state.leaveTo);
  const path = ready && selected ? load.index.pathsById.get(selected) : undefined;
  const above = ready ? trail.flatMap((id) => load.index.pathsById.get(id) ?? []) : [];
  const feature = ready
    ? load.index.featuresById.get((above[0] ?? path)?.feature ?? '')
    : undefined;

  return (
    <div
      style={
        {
          '--sidebar': `${widths.sidebar}px`,
          '--inspector': `${widths.inspector}px`,
        } as CSSProperties
      }
      className="grid h-full grid-cols-[var(--sidebar)_minmax(0,1fr)_var(--inspector)] grid-rows-[48px_minmax(0,1fr)_64px] max-[900px]:flex max-[900px]:h-auto max-[900px]:min-h-full max-[900px]:flex-col"
    >
      <TopBar
        project={ready ? load.index.document.project.name : undefined}
        feature={feature?.name}
        action={path?.name}
        above={above}
        onLeave={leaveTo}
      />
      {load.status === 'loading' && <LoadingPanel percent={load.percent} />}
      {refreshing && (
        <ProgressBar
          label="Loading the new map"
          className="appear-late fixed inset-x-0 top-12 z-10 rounded-none"
        />
      )}
      {load.status === 'error' && <ErrorPanel error={load.error} onRetry={reload} />}
      {ready && !hasFeatures && <EmptyPanel />}
      {ready && hasFeatures && (
        <>
          <Sidebar index={load.index} />
          <Canvas />
          <Timeline />
          <Inspector />
          {handle('sidebar')}
          {handle('inspector')}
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
