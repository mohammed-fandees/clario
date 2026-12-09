import type { ReactNode } from 'react';

const control =
  'grid size-9 flex-none place-items-center rounded-lg border transition-colors duration-[var(--dur-fast)] disabled:cursor-default disabled:opacity-45';
const quiet = `${control} border-line bg-raised text-text enabled:hover:border-muted`;
const primary = `${control} border-filament bg-filament text-on-filament disabled:border-line disabled:bg-raised disabled:text-muted`;

const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {children}
  </svg>
);

export function Timeline() {
  return (
    <section
      aria-label="Timeline"
      className="col-start-2 row-start-3 flex items-center gap-2.5 border-t border-line bg-surface px-3.5 max-[900px]:col-start-auto max-[900px]:row-auto max-[900px]:h-16"
    >
      <button type="button" className={quiet} aria-label="Previous step" disabled>
        <Icon>
          <path d="M16 5 7 12l9 7z" />
        </Icon>
      </button>
      <button type="button" className={primary} aria-label="Play" disabled>
        <Icon>
          <path d="M7 4v16l13-8z" />
        </Icon>
      </button>
      <button type="button" className={quiet} aria-label="Next step" disabled>
        <Icon>
          <path d="m8 5 9 7-9 7z" />
        </Icon>
      </button>
      <span className="font-mono text-[13px] whitespace-nowrap text-muted">No path yet</span>
      <div className="relative flex h-9 flex-1 items-center">
        <div className="absolute inset-x-0 h-0.5 rounded-sm bg-line" />
      </div>
    </section>
  );
}
