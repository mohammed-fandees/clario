import type { HostBridge } from '@clario/host-bridge';
import { useEffect } from 'react';
import { useViewerStore } from './context.tsx';

const CHECK_EVERY = 10_000;

/** Compares the map with the code on opening, on coming back to the tab, and now and then in between. */
export function useMapStatus(bridge: HostBridge): void {
  const store = useViewerStore();

  useEffect(() => {
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      await store.getState().checkMap(bridge);
      checking = false;
    };
    void check();
    const timer = setInterval(check, CHECK_EVERY);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [bridge, store]);
}
