import { useEffect } from 'react';
import { useViewerStore } from './context.tsx';
import { actionFromSearch, searchWithAction, searchWithStep, stepFromSearch } from './url.ts';

/** Keeps the selected action in the address bar, and restores it when the map first loads. */
export function useUrlSync(): void {
  const store = useViewerStore();

  useEffect(() => {
    let restored = false;

    const restore = () => {
      const { load, selectAction, setStep } = store.getState();
      if (restored || load.status !== 'ready') return;
      restored = true;
      const step = stepFromSearch(location.search);
      selectAction(actionFromSearch(location.search));
      setStep(step);
    };

    const unsubscribe = store.subscribe((state, previous) => {
      restore();
      if (!restored) return;
      if (state.selectedActionId === previous.selectedActionId && state.step === previous.step)
        return;
      const withAction = searchWithAction(location.search, state.selectedActionId);
      const search = searchWithStep(withAction, state.step);
      history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
    });

    restore();
    return unsubscribe;
  }, [store]);
}
