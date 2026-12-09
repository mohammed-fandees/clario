import { createContext, type ReactNode, useContext } from 'react';
import { useStore } from 'zustand';
import type { ViewerState, ViewerStore } from './store.ts';

const StoreContext = createContext<ViewerStore | null>(null);

export function StoreProvider({ store, children }: { store: ViewerStore; children: ReactNode }) {
  return <StoreContext value={store}>{children}</StoreContext>;
}

export function useViewerStore(): ViewerStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useViewerStore must be used inside <StoreProvider>');
  return store;
}

export function useViewer<T>(selector: (state: ViewerState) => T): T {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useViewer must be used inside <StoreProvider>');
  return useStore(store, selector);
}
