import type { ReactNode } from 'react';
import { pathProgress } from '../canvas/path-state.ts';
import { pathOf } from '../data/views.ts';
import { nameOnPath } from '../inspector/describe.ts';
import { speedLabel } from '../playback/speed.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';

const control =
  'grid size-9 flex-none cursor-pointer place-items-center rounded-lg border transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current) disabled:cursor-default disabled:opacity-45';
const quiet = `${control} border-line bg-raised text-text enabled:hover:border-muted`;
const primary = `${control} border-filament bg-filament text-on-filament disabled:border-line disabled:bg-raised disabled:text-muted`;

const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {children}
  </svg>
);

/** Past this many, ticks are too close together to hit, so a slider takes over. */
const MAX_TICKS = 40;

export function Timeline() {
  const store = useViewerStore();
  const load = useViewer((state) => state.load);
  const actionId = useViewer((state) => state.selectedActionId);
  const step = useViewer((state) => state.step);
  const open = useViewer((state) => state.open);
  const playing = useViewer((state) => state.playing);
  const speed = useViewer((state) => state.speed);

  const index = load.status === 'ready' ? load.index : undefined;
  const viewMode = useViewer((state) => state.viewMode);
  const action = index && pathOf(index, actionId, viewMode);
  const progress = index && action ? pathProgress(index, action, step, open) : undefined;
  const last = progress?.stepEdges.length ?? 0;
  const { stepBy, goToStep, togglePlay, cycleSpeed } = store.getState();

  const tickName = (i: number) => {
    if (i === 0) return 'Start';
    const edge = progress?.stepEdges[i - 1];
    const name = index && action && edge ? nameOnPath(index, action, edge.to) : '';
    const times = progress?.repeats[i - 1] ?? 1;
    return `Step ${i}: ${name}${times > 1 ? ` ×${times}` : ''}`;
  };

  return (
    <section
      aria-label="Timeline"
      className="col-start-2 row-start-3 flex items-center gap-2.5 border-t border-line bg-surface px-3.5 max-[900px]:h-16"
    >
      <button
        type="button"
        className={quiet}
        aria-label="Previous step"
        disabled={!progress || step === 0}
        onClick={() => stepBy(-1)}
      >
        <Icon>
          <path d="M16 5 7 12l9 7z" />
        </Icon>
      </button>
      <button
        type="button"
        className={primary}
        aria-label={playing ? 'Pause' : 'Play'}
        disabled={last === 0}
        onClick={togglePlay}
      >
        <Icon>
          {playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : <path d="M7 4v16l13-8z" />}
        </Icon>
      </button>
      <button
        type="button"
        className={quiet}
        aria-label="Next step"
        disabled={!progress || step >= last}
        onClick={() => stepBy(1)}
      >
        <Icon>
          <path d="m8 5 9 7-9 7z" />
        </Icon>
      </button>
      <span
        aria-live="polite"
        className="min-w-23 font-mono text-[13px] whitespace-nowrap text-muted"
      >
        {progress ? `step ${progress.step} / ${last}` : 'No path yet'}
      </span>
      <div className="relative flex h-9 flex-1 items-center">
        <div className="absolute inset-x-0 h-0.5 rounded-sm bg-line" />
        {progress && last > 0 && last <= MAX_TICKS && (
          <div
            data-fill
            className="absolute left-0 h-0.5 rounded-sm bg-filament transition-[width] duration-240 ease-out"
            style={{ width: `${(progress.step / last) * 100}%` }}
          />
        )}
        {progress && last > MAX_TICKS && (
          <input
            type="range"
            min={0}
            max={last}
            value={progress.step}
            onChange={(event) => goToStep(Number(event.target.value))}
            aria-label="Step"
            aria-valuetext={tickName(progress.step)}
            title={tickName(progress.step)}
            className="relative h-9 w-full cursor-pointer accent-(--filament)"
          />
        )}
        {progress && last <= MAX_TICKS && (
          <div className="relative flex w-full justify-between">
            {Array.from({ length: last + 1 }, (_, i) => {
              const state = i < progress.step ? 'done' : i === progress.step ? 'current' : 'ahead';
              return (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: ticks are positions on the rail and never reorder.
                  key={i}
                  type="button"
                  data-tick
                  data-state={state}
                  aria-label={tickName(i)}
                  {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}
                  onClick={() => goToStep(i)}
                  className="group grid size-5.5 cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--current)"
                >
                  <i
                    className={`block rounded-full border-2 transition-all duration-(--dur) ease-out ${
                      state === 'ahead'
                        ? 'size-2.5 border-line bg-surface group-hover:border-muted'
                        : state === 'done'
                          ? 'size-2.5 border-filament bg-filament'
                          : 'size-3.5 border-filament bg-filament shadow-[0_0_0_4px_var(--filament-soft)]'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label="Playback speed"
        onClick={cycleSpeed}
        className="h-9 flex-none cursor-pointer rounded-lg border border-line px-2.5 font-mono text-[13px] text-muted transition-colors duration-(--dur-fast) hover:border-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
      >
        {speedLabel(speed)}
      </button>
    </section>
  );
}
