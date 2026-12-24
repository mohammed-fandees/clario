import type { ReactNode } from 'react';
import { Mark } from '../brand/mark.tsx';
import type { LoadError } from '../data/load-error.ts';
import { ProgressBar } from './progress-bar.tsx';

const MAX_ISSUES = 5;

/** Renders `code` spans written with backticks in short copy. */
function withCode(text: string): ReactNode[] {
  return text.split(/`([^`]+)`/).map((part, i) =>
    i % 2 === 1 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional and never reorder
      <code key={i} className="rounded bg-raised px-1.5 py-0.5 font-mono text-[0.9em] text-text">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="canvas-grid col-span-full row-span-2 grid place-items-center overflow-auto p-6">
      <div className="flex w-full max-w-md flex-col items-start gap-3 rounded-xl border border-line bg-surface p-6">
        {children}
      </div>
    </div>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <h1 className="m-0 text-xl font-semibold text-balance">{children}</h1>
);

const Body = ({ children }: { children: ReactNode }) => (
  <p className="m-0 text-pretty text-muted">{children}</p>
);

/** `percent` is how much of the map has arrived, when the host can tell. */
export function LoadingPanel({ percent }: { percent?: number | undefined }) {
  const isChecking = percent === 100;
  const label = isChecking ? 'Checking the map' : 'Reading the map';
  return (
    <div className="col-span-full row-span-2 grid place-items-center" role="status">
      <div className="flex flex-col items-center gap-4">
        <Mark variant="full" size={56} draw />
        <p className="m-0 text-muted">{label}…</p>
        <ProgressBar
          label={label}
          percent={isChecking ? undefined : percent}
          className="appear-late w-48"
        />
      </div>
    </div>
  );
}

export function EmptyPanel() {
  return (
    <Frame>
      <Title>No entry points found yet.</Title>
      <Body>
        {withCode(
          'Clario looks for routes, pages, commands, exports and files that run by themselves. Check `include` in `clario.config.json` if your entry files are left out.',
        )}
      </Body>
    </Frame>
  );
}

export function ErrorPanel({ error, onRetry }: { error: LoadError; onRetry: () => void }) {
  const shown = error.issues.slice(0, MAX_ISSUES);
  const hidden = error.issues.length - shown.length;

  return (
    <Frame>
      <div role="alert" className="flex flex-col items-start gap-3">
        <Title>{error.title}</Title>
        <Body>{withCode(error.hint)}</Body>
      </div>
      {shown.length > 0 && (
        <ul
          aria-label="Problems"
          className="m-0 flex w-full list-none flex-col gap-1 rounded-lg bg-code p-3 font-mono text-xs"
        >
          {shown.map((issue) => (
            <li key={`${issue.path}:${issue.message}`} className="break-words">
              <span className="text-danger">{issue.path || '(document)'}</span>{' '}
              <span className="text-muted">{issue.message}</span>
            </li>
          ))}
          {hidden > 0 && <li className="text-muted">and {hidden} more</li>}
        </ul>
      )}
      <button
        type="button"
        onClick={onRetry}
        className="mt-1 h-9 rounded-lg bg-filament px-4 font-medium text-on-filament transition-opacity duration-[var(--dur-fast)] hover:opacity-90"
      >
        Try again
      </button>
    </Frame>
  );
}
