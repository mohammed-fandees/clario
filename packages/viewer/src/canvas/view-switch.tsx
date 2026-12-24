import type { ViewMode } from '../data/views.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';

const CHOICES: ReadonlyArray<{ id: ViewMode; label: string; hint: string }> = [
  { id: 'split', label: 'Split', hint: 'Each view is one step you can go into' },
  { id: 'combined', label: 'Combined', hint: 'The whole path, with every view in place' },
];

/** On a path that leads into views: shows them as single steps, or all of it at once. */
export function ViewSwitch({ count }: { count: number }) {
  const store = useViewerStore();
  const mode = useViewer((state) => state.viewMode);

  return (
    <div
      role="radiogroup"
      aria-label="Views on this path"
      className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1 text-[12px]"
    >
      <span aria-hidden="true" className="px-1.5 text-muted">
        {count} {count === 1 ? 'view' : 'views'}
      </span>
      {CHOICES.map(({ id, label, hint }) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control; the group carries the radio semantics.
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={mode === id}
          title={hint}
          onClick={() => store.getState().setViewMode(id)}
          className={`cursor-pointer rounded-md px-2 py-1 transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--current) ${
            mode === id ? 'bg-filament-soft text-text' : 'text-muted hover:text-text'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
