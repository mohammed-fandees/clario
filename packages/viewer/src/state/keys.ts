export type KeyCommand = 'focus-search' | 'escape';

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** Anything an event can target; `document` and `window` have no `closest`. */
  target: object | null;
}

const EDITABLE = 'input, textarea, select, [contenteditable]';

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
  if (event.key === '/' && !isEditableTarget(event.target)) return 'focus-search';
  return undefined;
}
