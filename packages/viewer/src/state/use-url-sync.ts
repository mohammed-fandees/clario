import { useEffect } from 'react';
import { useViewerStore } from './context.tsx';
import { actionFromSearch, searchWithAction } from './url.ts';

/** Keeps the selected action in the address bar, and restores it when the map first loads. */
export function useUrlSync(): void {
  const store = useViewerStore();

  useEffect(() => {
    let restored = false;

    const restore = () => {
      const { load, selectAction } = store.getState();
      if (restored || load.status !== 'ready') return;
      restored = true;
      selectAction(actionFromSearch(location.search));
    };

    const unsubscribe = store.subscribe((state, previous) => {
      restore();
      if (state.selectedActionId === previous.selectedActionId || !restored) return;
      const search = searchWithAction(location.search, state.selectedActionId);
      history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
    });

    restore();
    return unsubscribe;
  }, [store]);
}
