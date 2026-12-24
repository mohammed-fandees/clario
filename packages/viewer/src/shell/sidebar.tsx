import { useEffect, useRef } from 'react';
import { featureIconName } from '../data/feature-icon.ts';
import { buildFeatureTree, noiseSummary } from '../data/feature-tree.ts';
import type { GraphIndex } from '../data/graph.ts';
import { useViewer } from '../state/context.tsx';
import { FeatureIcon } from './feature-icon.tsx';

const Chevron = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className="flex-none text-muted transition-transform duration-[var(--dur)] ease-out group-aria-[expanded=false]:-rotate-90"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

function SearchField() {
  const query = useViewer((state) => state.query);
  const setQuery = useViewer((state) => state.setQuery);
  const requests = useViewer((state) => state.searchFocusRequests);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (requests === 0) return;
    input.current?.focus();
    input.current?.select();
  }, [requests]);

  return (
    <label className="mx-3 mt-2.5 mb-1.5 flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 focus-within:border-filament">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
        className="flex-none text-muted"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          if (query) setQuery('');
          else event.currentTarget.blur();
        }}
        placeholder="Find an action"
        aria-label="Find an action"
        autoComplete="off"
        className="h-9 flex-1 appearance-none border-0 bg-transparent text-base text-text outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="flex-none rounded-[5px] border border-b-2 border-line bg-raised px-1.5 font-mono text-xs text-muted">
        /
      </kbd>
    </label>
  );
}

export function Sidebar({ index }: { index: GraphIndex }) {
  const { stats } = index.document;
  const query = useViewer((state) => state.query);
  const collapsed = useViewer((state) => state.collapsed);
  const selected = useViewer((state) => state.selectedActionId);
  const toggleFeature = useViewer((state) => state.toggleFeature);
  const selectAction = useViewer((state) => state.selectAction);

  const rows = buildFeatureTree(index, query);
  const searching = query.trim() !== '';
  const noise = noiseSummary(index);

  return (
    <aside
      aria-label="Features and actions"
      className="col-start-1 row-span-2 row-start-2 flex flex-col overflow-hidden border-r border-line bg-surface max-[900px]:border-r-0 max-[900px]:border-b"
    >
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1 font-semibold">
        Features
        <span className="font-mono text-xs font-normal text-muted">{stats.features}</span>
      </div>
      <SearchField />
      <nav
        className="flex-1 overflow-auto px-2 pt-1 pb-3 max-[900px]:max-h-44"
        aria-label="Features"
      >
        {rows.length === 0 && (
          <p className="m-0 p-2 text-[13px] text-muted">No action matches "{query.trim()}".</p>
        )}
        {rows.map(({ feature, actions }) => {
          const open = searching || !collapsed.has(feature.id);
          const hasSelection = actions.some((leaf) => leaf.action.id === selected);
          return (
            <div key={feature.id}>
              <button
                type="button"
                aria-expanded={open}
                aria-disabled={searching || undefined}
                onClick={() => {
                  if (!searching) toggleFeature(feature.id);
                }}
                className="group flex w-full items-center gap-2 rounded-[7px] px-2 py-[7px] text-left transition-colors duration-[var(--dur-fast)] enabled:not-aria-disabled:hover:bg-raised aria-disabled:cursor-default"
              >
                <Chevron />
                <span className={hasSelection ? 'text-filament-text' : 'text-muted'}>
                  <FeatureIcon name={featureIconName(feature)} />
                </span>
                <span>
                  {feature.name} <span className="text-muted">({actions.length})</span>
                </span>
              </button>
              {open && (
                <ul className="tree list-none">
                  {actions.map(({ action, label, verb }) => (
                    <li key={action.id} className="leaf">
                      <button
                        type="button"
                        onClick={() => selectAction(action.id)}
                        title={action.name}
                        aria-current={action.id === selected ? 'true' : 'false'}
                        className="group flex min-h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 py-[7px] text-left text-muted transition-colors duration-[var(--dur-fast)] aria-[current=false]:hover:bg-raised aria-[current=false]:hover:text-text aria-[current=true]:bg-filament-soft aria-[current=true]:text-filament-text"
                      >
                        <span
                          aria-hidden="true"
                          className="size-[5px] flex-none rounded-full bg-current opacity-60 group-aria-[current=true]:opacity-100"
                        />
                        <span className="flex-1 truncate font-mono text-[13px]">{label}</span>
                        {verb && (
                          <span className="flex-none font-mono text-[10.5px] font-medium opacity-75">
                            {verb}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      {noise.shown.length > 0 && (
        <p className="m-0 mx-2 border-t border-line px-2 py-2.5 text-[13px] text-muted max-[900px]:hidden">
          Hidden as noise:{' '}
          {noise.shown.map((name, i) => (
            <span key={name}>
              {i > 0 && ', '}
              <code className="font-mono text-xs text-text">{name}</code>
            </span>
          ))}
          {noise.more > 0 && ` and ${noise.more} more`}
        </p>
      )}
      <div className="truncate border-t border-line px-3.5 py-2.5 font-mono text-xs text-muted max-[900px]:hidden">
        {stats.nodes} functions · {stats.edges} calls
      </div>
    </aside>
  );
}
