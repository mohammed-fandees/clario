import { useEffect } from 'react';
import { useViewerStore } from './context.tsx';
import {
  actionFromSearch,
  modeFromSearch,
  searchWithAction,
  searchWithStep,
  searchWithViews,
  stepFromSearch,
  trailFromSearch,
} from './url.ts';

/**
 * Keeps the selected action and step in the address bar, and restores them when the map first
 * loads. Each action is a stop for the browser's Back button; steps are not, or Back would crawl.
 */
export function useUrlSync(): void {
  const store = useViewerStore();

  useEffect(() => {
    let restored = false;
    let applying = false;

    const apply = () => {
      const { selectAction, setViewMode, goToWholeStep } = store.getState();
      const step = stepFromSearch(location.search);
      applying = true;
      const trail = trailFromSearch(location.search);
      setViewMode(modeFromSearch(location.search));
      selectAction(actionFromSearch(location.search), trail.length > 0 ? trail : undefined);
      goToWholeStep(step);
      applying = false;
    };

    const restore = () => {
      if (restored || store.getState().load.status !== 'ready') return;
      restored = true;
      apply();
    };

    const unsubscribe = store.subscribe((state, previous) => {
      restore();
      if (!restored || applying) return;
      if (
        state.selectedActionId === previous.selectedActionId &&
        state.trail === previous.trail &&
        state.viewMode === previous.viewMode &&
        state.step === previous.step &&
        state.open === previous.open
      ) {
        return;
      }
      const withAction = searchWithAction(location.search, state.selectedActionId);
      const withViews = searchWithViews(withAction, state.trail, state.viewMode);
      const search = searchWithStep(withViews, state.wholeStep());
      const url = `${location.pathname}${search}${location.hash}`;
      if (state.selectedActionId === previous.selectedActionId) history.replaceState(null, '', url);
      else history.pushState(null, '', url);
    });

    const onPopState = () => {
      if (restored) apply();
    };
    window.addEventListener('popstate', onPopState);

    restore();
    return () => {
      unsubscribe();
      window.removeEventListener('popstate', onPopState);
    };
  }, [store]);
}
