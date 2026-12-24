import { type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { MIN_PANEL, type Panel } from '../state/use-panel-widths.ts';

const KEY_STEP = 16;

interface PanelHandleProps {
  panel: Panel;
  width: number;
  max: number;
  onResize: (width: number) => void;
  onReset: () => void;
}

/** The edge between the map and a side panel: drag it, use the arrow keys, or double click to reset. */
export function PanelHandle({ panel, width, max, onResize, onReset }: PanelHandleProps) {
  // The inspector sits on the right, so it grows as its edge moves left.
  const direction = panel === 'inspector' ? -1 : 1;
  const resize = useRef(onResize);
  resize.current = onResize;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const from = event.clientX;
    const move = (e: globalThis.PointerEvent) =>
      resize.current(width + (e.clientX - from) * direction);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    onResize(width + (event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP) * direction);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> can't be focused and dragged; this is the ARIA window splitter.
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={panel === 'inspector' ? 'Resize the inspector' : 'Resize the sidebar'}
      aria-valuenow={width}
      aria-valuemin={MIN_PANEL}
      aria-valuemax={Math.round(max)}
      tabIndex={0}
      title="Drag to resize, double click to reset"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
      className={`relative z-20 row-span-2 row-start-2 w-2 cursor-col-resize touch-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:transition-colors after:duration-(--dur-fast) hover:after:bg-filament active:after:bg-filament focus-visible:outline-none focus-visible:after:bg-(--current) max-[900px]:hidden ${
        panel === 'inspector'
          ? 'col-start-3 -ml-1 justify-self-start'
          : 'col-start-1 -mr-1 justify-self-end'
      }`}
    />
  );
}
