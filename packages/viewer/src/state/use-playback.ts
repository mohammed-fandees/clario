import { useEffect } from 'react';
import { stepDelay } from '../playback/speed.ts';
import { useViewer, useViewerStore } from './context.tsx';

const FIRST_STEP_DELAY = 200;

/** While Play is on, moves to the next step after a rest, and lets the store stop at the end. */
export function usePlayback(): void {
  const store = useViewerStore();
  const playing = useViewer((state) => state.playing);
  const step = useViewer((state) => state.step);
  const speed = useViewer((state) => state.speed);

  useEffect(() => {
    if (!playing) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = step === 0 ? (reduced ? 0 : FIRST_STEP_DELAY) : stepDelay(speed);
    const timer = setTimeout(() => store.getState().advance(), delay);
    return () => clearTimeout(timer);
  }, [playing, step, speed, store]);
}
