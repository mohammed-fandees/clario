import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Size, View } from './viewport.ts';
import { fitView, zoomAt } from './viewport.ts';

const BUTTON_ZOOM = 1.25;
const WHEEL_SENSITIVITY = 0.0015;

/**
 * Pan and zoom for the canvas. The view refits whenever `content` changes (a new action),
 * and when the pane resizes until the user has moved it themselves.
 */
export function useViewport(content: Size | null) {
  const paneRef = useRef<HTMLElement | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const moved = useRef(false);
  const contentRef = useRef(content);
  contentRef.current = content;

  const paneSize = useCallback((): Size => {
    const rect = paneRef.current?.getBoundingClientRect();
    return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
  }, []);

  const fit = useCallback(() => {
    const size = contentRef.current;
    if (!size) return;
    moved.current = false;
    setView(fitView(size, paneSize()));
  }, [paneSize]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new content size is the cue to refit.
  useLayoutEffect(fit, [content?.width, content?.height, fit]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const observer = new ResizeObserver(() => {
      if (!moved.current) fit();
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, [fit]);

  const zoomFrom = useCallback(
    (factor: number, anchor?: { x: number; y: number }) => {
      const size = paneSize();
      moved.current = true;
      setView((current) =>
        zoomAt(current, factor, anchor ?? { x: size.width / 2, y: size.height / 2 }),
      );
    },
    [paneSize],
  );

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = pane.getBoundingClientRect();
      zoomFrom(Math.exp(-event.deltaY * WHEEL_SENSITIVITY), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    pane.addEventListener('wheel', onWheel, { passive: false });
    return () => pane.removeEventListener('wheel', onWheel);
  }, [zoomFrom]);

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest('[data-node-id], button')) return;
    let last = { x: event.clientX, y: event.clientY };
    const move = (e: PointerEvent) => {
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      moved.current = true;
      setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);

  return {
    paneRef,
    view,
    fit,
    zoomIn: () => zoomFrom(BUTTON_ZOOM),
    zoomOut: () => zoomFrom(1 / BUTTON_ZOOM),
    onPointerDown,
  };
}
