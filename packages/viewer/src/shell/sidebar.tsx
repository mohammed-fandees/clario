import type { CgraphView } from '@clario/schema';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { featureIconName } from '../data/feature-icon.ts';
import { buildFeatureTree, noiseSummary } from '../data/feature-tree.ts';
import { searchFunctions } from '../data/function-search.ts';
import type { GraphIndex } from '../data/graph.ts';
import { viewsIn } from '../data/views.ts';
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

/** The results in the order they are listed, actions first. */
const results = () => [...document.querySelectorAll<HTMLElement>('[data-result]')];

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
          if (event.key === 'ArrowDown' || (event.key === 'Enter' && query.trim())) {
            const [first] = results();
            event.preventDefault();
            if (event.key === 'Enter') first?.click();
            else first?.focus();
            return;
          }
          if (event.key !== 'Escape') return;
          if (query) setQuery('');
          else event.currentTarget.blur();
        }}
        placeholder="Search by name"
        aria-label="Find an action or function"
        autoComplete="off"
        className="h-9 flex-1 appearance-none border-0 bg-transparent text-base text-text outline-none placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="flex-none rounded-[5px] border border-b-2 border-line bg-raised px-1.5 font-mono text-xs text-muted">
        /
      </kbd>
    </label>
  );
}

interface ViewTreeProps {
  index: GraphIndex;
  /** The path whose views are listed, and the way to it. */
  id: string;
  above: readonly string[];
  /** The paths from the action down to the one shown. */
  line: readonly string[];
}

/** The views of a path, with those of the one the reader is in opened below it. */
function ViewTree({ index, id, above, line }: ViewTreeProps) {
  const [showsShared, setShowsShared] = useState(false);
  const path = index.pathsById.get(id);
  const trail = [...above, id];
  const views = path ? viewsIn(index, path).filter((view) => !above.includes(view.id)) : [];
  if (views.length === 0) return null;
  const own = views.filter((view) => !index.sharedViews.has(view.id));
  const shared = views.filter((view) => index.sharedViews.has(view.id));
  const isOpen = showsShared || shared.some((view) => view.id === line[trail.length]);
  const rowOf = (view: CgraphView) => (
    <ViewRow key={view.id} index={index} view={view} trail={trail} line={line} />
  );
  return (
    <ul aria-label={`Views of ${path?.name}`} className="tree tree-views list-none">
      {own.map(rowOf)}
      {shared.length > 0 && !isOpen && (
        <li className="leaf">
          <button
            type="button"
            title="Parts many pages have in common, such as dialogs"
            onClick={() => setShowsShared(true)}
            className={`${VIEW_ROW} text-[12px] hover:bg-raised hover:text-text`}
          >
            {shared.length} shared {shared.length === 1 ? 'view' : 'views'}
          </button>
        </li>
      )}
      {isOpen && shared.map(rowOf)}
    </ul>
  );
}

const VIEW_ROW =
  'flex min-h-7.5 w-full items-center gap-2 rounded-[7px] px-2 py-1 text-left text-muted transition-colors duration-[var(--dur-fast)]';

interface ViewRowProps {
  index: GraphIndex;
  view: CgraphView;
  /** The way to it, the path that lists it last. */
  trail: readonly string[];
  line: readonly string[];
}

function ViewRow({ index, view, trail, line }: ViewRowProps) {
  const selectAction = useViewer((state) => state.selectAction);
  // The same view can be listed under two paths; the reader is in it through one of them.
  const isOnLine = line[trail.length] === view.id;
  const isShown = isOnLine && line.length === trail.length + 1;
  return (
    <li className="leaf">
      <button
        type="button"
        data-result
        title={`${view.name}, ${view.steps.length} steps`}
        aria-current={isShown ? 'true' : 'false'}
        onClick={() => selectAction(view.id, trail)}
        className={`${VIEW_ROW} aria-[current=false]:hover:bg-raised aria-[current=false]:hover:text-text aria-[current=true]:bg-filament-soft aria-[current=true]:text-filament-text`}
      >
        <span className="flex-1 truncate font-mono text-[12.5px]">{view.name}</span>
        <span className="flex-none font-mono text-[10.5px] opacity-75">{view.steps.length}</span>
      </button>
      {isOnLine && <ViewTree index={index} id={view.id} above={trail} line={line} />}
    </li>
  );
}

export function Sidebar({ index }: { index: GraphIndex }) {
  const { stats } = index.document;
  const query = useViewer((state) => state.query);
  const collapsed = useViewer((state) => state.collapsed);
  const selected = useViewer((state) => state.selectedActionId);
  const trail = useViewer((state) => state.trail);
  const line = selected ? [...trail, selected] : [];
  const toggleFeature = useViewer((state) => state.toggleFeature);
  const selectAction = useViewer((state) => state.selectAction);

  const openFunction = useViewer((state) => state.openFunction);
  const focusSearch = useViewer((state) => state.requestSearchFocus);

  const rows = buildFeatureTree(index, query);
  const functions = searchFunctions(index, query);
  const searching = query.trim() !== '';
  const noise = noiseSummary(index);

  const tree = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another path is the cue to scroll.
  useEffect(() => {
    const row = tree.current?.querySelector('[aria-current="true"]');
    // The whole leaf, so the views listed below a page come into sight with it.
    row?.closest('.leaf')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const onArrow = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const list = results();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' && at === 0) focusSearch();
    else list[at + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  };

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
        ref={tree}
        className="flex-1 overflow-auto px-2 pt-1 pb-3 max-[900px]:max-h-44"
        aria-label="Features"
        onKeyDown={onArrow}
      >
        {rows.length === 0 && functions.total === 0 && (
          <p className="m-0 p-2 text-[13px] text-muted">Nothing matches "{query.trim()}".</p>
        )}
        {rows.map(({ feature, actions }) => {
          const open = searching || !collapsed.has(feature.id);
          const hasSelection = actions.some((leaf) => leaf.action.id === line[0]);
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
                        data-result
                        onClick={() => selectAction(action.id)}
                        title={
                          action.also
                            ? `${action.name}, started from ${action.also.length + 1} places`
                            : action.name
                        }
                        aria-current={action.id === selected ? 'true' : 'false'}
                        className="group flex min-h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 py-[7px] text-left text-muted transition-colors duration-[var(--dur-fast)] aria-[current=false]:hover:bg-raised aria-[current=false]:hover:text-text aria-[current=true]:bg-filament-soft aria-[current=true]:text-filament-text"
                      >
                        <span
                          aria-hidden="true"
                          className="size-[5px] flex-none rounded-full bg-current opacity-60 group-aria-[current=true]:opacity-100"
                        />
                        <span className="flex-1 truncate font-mono text-[13px]">{label}</span>
                        {action.also && (
                          <span className="flex-none font-mono text-[10.5px] opacity-75">
                            ×{action.also.length + 1}
                          </span>
                        )}
                        {verb && (
                          <span className="flex-none font-mono text-[10.5px] font-medium opacity-75">
                            {verb}
                          </span>
                        )}
                      </button>
                      {action.id === line[0] && (
                        <ViewTree index={index} id={action.id} above={[]} line={line} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {functions.items.length > 0 && (
          <>
            <h2 className="m-0 mt-2 border-t border-line px-2 pt-3 pb-1 text-[12px] font-medium text-muted">
              Functions <span className="font-mono">{functions.total}</span>
            </h2>
            <ul aria-label="Functions" className="m-0 list-none p-0">
              {functions.items.map(({ id, name, file, reach }) => (
                <li key={id}>
                  <button
                    type="button"
                    data-result
                    title={`${name}\n${file}`}
                    onClick={() => openFunction(id)}
                    className="flex w-full flex-col gap-0.5 rounded-[7px] px-2.5 py-[7px] text-left text-muted transition-colors duration-[var(--dur-fast)] hover:bg-raised hover:text-text"
                  >
                    <span className="flex w-full items-baseline gap-2">
                      <span className="flex-1 truncate font-mono text-[13px] text-text">
                        {name}
                      </span>
                      <span className="flex-none text-[11px]">{reach}</span>
                    </span>
                    <span className="w-full truncate text-[12px]">{file}</span>
                  </button>
                </li>
              ))}
            </ul>
            {functions.total > functions.items.length && (
              <p className="m-0 px-2.5 py-1.5 text-[12px] text-muted">
                and {functions.total - functions.items.length} more. Type more to narrow it down.
              </p>
            )}
          </>
        )}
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
