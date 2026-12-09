import type { HostBridge } from '@clario/host-bridge';
import { createContext, type ReactNode, useContext } from 'react';

const BridgeContext = createContext<HostBridge | null>(null);

export function BridgeProvider({ bridge, children }: { bridge: HostBridge; children: ReactNode }) {
  return <BridgeContext value={bridge}>{children}</BridgeContext>;
}

export function useBridge(): HostBridge {
  const bridge = useContext(BridgeContext);
  if (!bridge) throw new Error('useBridge must be used inside <BridgeProvider>');
  return bridge;
}
