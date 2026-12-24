import { Fragment } from 'react';
import { Mark } from '../brand/mark.tsx';
import { useTheme } from '../state/use-theme.ts';
import { StaleNotice } from './stale-notice.tsx';

const SunIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  </svg>
);

const MoonIcon = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />
  </svg>
);

interface TopBarProps {
  project?: string | undefined;
  feature?: string | undefined;
  action?: string | undefined;
  /** The paths a view was entered through, outermost first. */
  above?: readonly { id: string; name: string }[];
  onLeave?: (id: string) => void;
}

export function TopBar({ project, feature, action, above = [], onLeave }: TopBarProps) {
  const { theme, toggle } = useTheme();

  return (
    <header className="col-span-full flex items-center gap-3.5 border-b border-line bg-surface px-3.5 max-[900px]:order-first">
      <Mark />
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 overflow-hidden whitespace-nowrap text-muted"
      >
        <span className={action ? undefined : 'font-medium text-text'}>{project ?? 'Clario'}</span>
        {feature && (
          <>
            <span aria-hidden="true">/</span>
            <span>{feature}</span>
          </>
        )}
        {above.map(({ id, name }) => (
          <Fragment key={id}>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => onLeave?.(id)}
              className="min-w-0 cursor-pointer truncate rounded font-mono underline decoration-line underline-offset-3 transition-colors duration-(--dur-fast) hover:text-text hover:decoration-muted focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-(--current)"
            >
              {name}
            </button>
          </Fragment>
        ))}
        {action && (
          <>
            <span aria-hidden="true">/</span>
            <span className="truncate font-mono font-medium text-text">{action}</span>
          </>
        )}
      </nav>
      <div className="flex-1" />
      <StaleNotice />
      <button
        type="button"
        onClick={toggle}
        aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        className="grid size-8 place-items-center rounded-lg text-muted transition-colors duration-[var(--dur-fast)] hover:bg-raised hover:text-text"
      >
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </button>
    </header>
  );
}
