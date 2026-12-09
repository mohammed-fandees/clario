import { useViewer, useViewerStore } from '../state/context.tsx';
import type { ArrowMerge } from './scope.ts';

const CHOICES: ReadonlyArray<{ id: ArrowMerge; label: string; hint: string }> = [
  { id: 'runs', label: 'In a row', hint: 'One arrow for calls that follow each other on the path' },
  { id: 'all', label: 'All', hint: 'One arrow for every call between the same two functions' },
];

/** Picks which repeated calls share an arrow on the map. */
export function MergeSwitch() {
  const store = useViewerStore();
  const merge = useViewer((state) => state.merge);

  return (
    <div
      role="radiogroup"
      aria-label="Merge repeated calls"
      className="absolute right-3 top-3 flex items-center gap-1 rounded-lg border border-line bg-surface p-1 text-[12px]"
    >
      <span aria-hidden="true" className="px-1.5 text-muted">
        Merge calls
      </span>
      {CHOICES.map(({ id, label, hint }) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control; the group carries the radio semantics.
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={merge === id}
          title={hint}
          onClick={() => store.getState().setMerge(id)}
          className={`cursor-pointer rounded-md px-2 py-1 transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--current) ${
            merge === id ? 'bg-filament-soft text-text' : 'text-muted hover:text-text'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
