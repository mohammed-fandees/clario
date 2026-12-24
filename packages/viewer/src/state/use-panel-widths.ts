import { useCallback, useEffect, useState } from 'react';

export type Panel = 'sidebar' | 'inspector';
export type PanelWidths = Record<Panel, number>;

const STORAGE_KEY = 'clario-panels';
export const MIN_PANEL = 240;
/** The map never gets narrower than this by widening a panel. */
const MIN_MAP = 320;
const NARROW_WINDOW = 1100;

const defaults = (windowWidth: number): PanelWidths =>
  windowWidth <= NARROW_WINDOW
    ? { sidebar: 220, inspector: 300 }
    : { sidebar: 248, inspector: 340 };

function saved(): Partial<PanelWidths> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (typeof value !== 'object' || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter(([, width]) => typeof width === 'number' && width > 0),
    );
  } catch {
    return {};
  }
}

/** The widest a panel may be: half the window, or less when the other panel and the map need it. */
const widest = (windowWidth: number, other: number): number =>
  Math.max(MIN_PANEL, Math.min(windowWidth / 2, windowWidth - other - MIN_MAP));

/** Widths of the side panels: what the user chose, within what this window has room for. */
export function usePanelWidths() {
  const [chosen, setChosen] = useState<Partial<PanelWidths>>(saved);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const first = defaults(windowWidth);
  const wanted = { ...first, ...chosen };
  const sidebar = Math.min(wanted.sidebar, widest(windowWidth, MIN_PANEL));
  const inspector = Math.min(wanted.inspector, widest(windowWidth, sidebar));
  const widths: PanelWidths = { sidebar, inspector };
  const max: PanelWidths = {
    sidebar: widest(windowWidth, inspector),
    inspector: widest(windowWidth, sidebar),
  };

  const save = useCallback((next: Partial<PanelWidths>) => {
    setChosen(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage can be blocked; the widths then last for this page only.
    }
  }, []);

  const resize = (panel: Panel, width: number) =>
    save({
      ...chosen,
      [panel]: Math.round(Math.max(MIN_PANEL, Math.min(max[panel], width))),
    });
  const reset = (panel: Panel) => {
    const { [panel]: _, ...rest } = chosen;
    save(rest);
  };

  return { widths, max, resize, reset };
}
