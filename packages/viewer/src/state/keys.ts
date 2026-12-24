export type KeyCommand =
  | 'focus-search'
  | 'escape'
  | 'next'
  | 'previous'
  | 'toggle-play'
  | 'open-editor';

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** Anything an event can target; `document` and `window` have no `closest`. */
  target: object | null;
}

const inside = (target: object | null, selector: string): boolean => {
  const closest = (target as { closest?: unknown } | null)?.closest;
  return typeof closest === 'function' && (target as Element).closest(selector) !== null;
};

/** A slider is an input, but nobody types in it: the path keys keep working there. */
const EDITABLE = 'input:not([type=range]), textarea, select, [contenteditable]';

export const isEditableTarget = (target: object | null): boolean => {
  const closest = (target as { closest?: unknown } | null)?.closest;
  return typeof closest === 'function' && (target as Element).closest(EDITABLE) !== null;
};

/** Maps a key press to a viewer command. Modifier chords are checked before plain keys. */
export function keyCommand(event: KeyLike): KeyCommand | undefined {
  const chord = event.ctrlKey || event.metaKey;

  if (chord && !event.altKey && event.key.toLowerCase() === 'k') return 'focus-search';
  if (chord || event.altKey) return undefined;

  if (event.key === 'Escape') return 'escape';
  if (isEditableTarget(event.target)) return undefined;
  if (event.key === '/') return 'focus-search';

  const key = event.key.toLowerCase();
  if (key === 'j') return 'next';
  if (key === 'k') return 'previous';
  if (key === 'o') return 'open-editor';
  if (key === 'arrowright' || key === 'arrowleft') {
    return inside(event.target, '[role=tablist], [role=separator]')
      ? undefined
      : key === 'arrowright'
        ? 'next'
        : 'previous';
  }
  if (key === ' ') return inside(event.target, 'button, a, [role=tab]') ? undefined : 'toggle-play';
  return undefined;
}
