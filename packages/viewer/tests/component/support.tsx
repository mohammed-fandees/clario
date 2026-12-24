import { createMemoryBridge, type HostBridge, HostBridgeError } from '@clario/host-bridge';
import { render } from 'vitest-browser-react';
import { App } from '../../src/app.tsx';
import '../../src/styles.css';

export const bridgeFor = (graph: unknown): HostBridge => createMemoryBridge({ graph });

export const failingBridge = (code: 'unavailable' | 'not-found' | 'invalid'): HostBridge => ({
  loadGraph: async () => {
    throw new HostBridgeError(code, code);
  },
  readSource: async () => {
    throw new HostBridgeError(code, code);
  },
  openInEditor: async () => {
    throw new HostBridgeError(code, code);
  },
  mapStatus: async () => {
    throw new HostBridgeError(code, code);
  },
});

export const renderApp = (bridge: HostBridge) => render(<App bridge={bridge} />);

export const bridgeWith = (options: Parameters<typeof createMemoryBridge>[0]): HostBridge =>
  createMemoryBridge(options);
