import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { pathProgress } from '../canvas/path-state.ts';
import { useBridge } from '../host/bridge-context.tsx';
import { CodeView } from '../inspector/code-view.tsx';
import {
  describeNode,
  entrySource,
  type NodeDetails,
  nameOnPath,
  type RelatedNode,
} from '../inspector/describe.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';
import type { InspectorTab } from '../state/store.ts';

const EMPTY = 'Pick an action to inspect each step: what it received, what it calls, and its code.';

const TABS: InspectorTab[] = ['step', 'path'];

export function Inspector() {
  const store = useViewerStore();
  const load = useViewer((state) => state.load);
  const actionId = useViewer((state) => state.selectedActionId);
  const step = useViewer((state) => state.step);
  const open = useViewer((state) => state.open);
  const tab = useViewer((state) => state.tab);
  const picked = useViewer((state) => state.selectedNodeId);

  const index = load.status === 'ready' ? load.index : undefined;
  const action = index && actionId ? index.actionsById.get(actionId) : undefined;
  const progress = index && action ? pathProgress(index, action, step, open) : undefined;
  const tabRefs = useRef(new Map<InspectorTab, HTMLButtonElement>());

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const next =
      TABS[(TABS.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : -1) + 2) % 2] ?? 'step';
    store.getState().setTab(next);
    tabRefs.current.get(next)?.focus();
  };

  return (
    <aside
      aria-label="Inspector"
      className="col-start-3 row-span-2 row-start-2 overflow-auto border-l border-line bg-surface max-[900px]:border-l-0"
    >
      {!index || !action || !progress ? (
        <p className="m-0 px-4 py-4 text-[13px] text-muted">{EMPTY}</p>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Inspector views"
            onKeyDown={onKeyDown}
            className="sticky top-0 z-10 flex gap-1 border-b border-line bg-surface px-3 pt-2"
          >
            {TABS.map((id) => (
              <button
                key={id}
                ref={(el) => {
                  if (el) tabRefs.current.set(id, el);
                }}
                type="button"
                role="tab"
                aria-selected={tab === id}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => store.getState().setTab(id)}
                className={`-mb-px cursor-pointer border-b-2 px-2.5 py-2 text-[13px] transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--current) ${
                  tab === id
                    ? 'border-filament text-text'
                    : 'border-transparent text-muted hover:text-text'
                }`}
              >
                {id === 'step' ? 'Step' : `Path · ${progress.stepEdges.length + 1}`}
              </button>
            ))}
          </div>
          {tab === 'step' ? (
            <StepPanel
              details={describeNode(index, action, picked ?? progress.now, progress.currentEdge)}
            />
          ) : (
            <PathPanel />
          )}
        </>
      )}
    </aside>
  );
}

const SECTION = 'border-b border-line px-4 py-3.5';
const HEADING = 'm-0 mb-2 text-[12px] font-medium text-muted';

function StepPanel({ details }: { details: NodeDetails | undefined }) {
  const store = useViewerStore();
  if (!details) return null;
  const { received, calls, callers } = details;

  return (
    <div role="tabpanel" aria-label="Step">
      <div className="border-b border-line px-4 pt-4 pb-3">
        <h2 className="m-0 font-mono text-[17px] font-medium wrap-break-word">{details.title}</h2>
        <p className="m-0 mt-1 font-mono text-[12px] wrap-break-word text-muted">{details.place}</p>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {details.chips.map((chip) => (
            <span
              key={chip}
              className="rounded border border-line px-1.5 font-mono text-[11px] text-muted"
            >
              {chip}
            </span>
          ))}
        </div>
      </div>

      {received.rows.length > 0 && (
        <section className={SECTION}>
          <h3 className={HEADING}>{received.heading}</h3>
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 font-mono text-[12.5px]">
            {received.rows.map((row) => (
              <div key={row.label} className="contents">
                <dt className="text-(--current)">{row.label}</dt>
                <dd className="m-0 wrap-break-word">
                  {row.value ?? <span className="text-muted">{received.missing}</span>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {calls.length > 0 && (
        <Related title="Calls, in order" items={calls} onPick={store.getState().selectNode} />
      )}
      {callers.length > 0 && (
        <Related title="Called by" items={callers} onPick={store.getState().selectNode} />
      )}

      <section className={SECTION}>
        {details.packageName ? (
          <p className="m-0 text-[13px] text-muted">
            Code from the {details.packageName} package. Clario maps your code and stops at package
            boundaries.
          </p>
        ) : (
          details.source && (
            <>
              <h3 className={HEADING}>{details.source.file}</h3>
              <CodeView
                file={details.source.file}
                span={details.source.span}
                callLines={details.callLines}
              />
              <OpenInEditor details={details} />
            </>
          )
        )}
      </section>
    </div>
  );
}

function Related({
  title,
  items,
  onPick,
}: {
  title: string;
  items: RelatedNode[];
  onPick: (id: string) => void;
}) {
  return (
    <section className={SECTION}>
      <h3 className={HEADING}>{title}</h3>
      <ul aria-label={title} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same function can be called twice.
          <li key={`${item.nodeId}:${i}`}>
            <button
              type="button"
              onClick={() => onPick(item.nodeId)}
              className="-mx-2 flex w-[calc(100%+16px)] cursor-pointer justify-between gap-2.5 rounded-md px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors duration-(--dur-fast) hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--current)"
            >
              <span className="min-w-0 wrap-break-word">{item.name}</span>
              <span className="whitespace-nowrap text-muted">
                {item.await && 'await · '}
                {item.line !== undefined && `line ${item.line}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function OpenInEditor({ details }: { details: NodeDetails }) {
  const bridge = useBridge();
  const requests = useViewer((state) => state.openEditorRequests);
  const [failed, setFailed] = useState(false);
  const seen = useRef(requests);
  const source = details.source;

  const open = () => {
    if (!source) return;
    setFailed(false);
    bridge.openInEditor({ file: source.file, span: source.span }).catch(() => setFailed(true));
  };
  const latest = useRef(open);
  latest.current = open;

  useEffect(() => {
    if (requests === seen.current) return;
    seen.current = requests;
    latest.current();
  }, [requests]);

  return (
    <div className="mt-3 flex items-center gap-3">
      <button
        type="button"
        onClick={open}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-raised px-3 py-1.5 text-[13px] transition-colors duration-(--dur-fast) hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
      >
        Open in editor
        <kbd className="rounded border border-line px-1.5 font-sans text-[11px] text-muted">O</kbd>
      </button>
      {failed && <span className="text-[13px] text-danger">Couldn't open the editor.</span>}
    </div>
  );
}

function PathPanel() {
  const store = useViewerStore();
  const load = useViewer((state) => state.load);
  const actionId = useViewer((state) => state.selectedActionId);
  const step = useViewer((state) => state.step);
  const open = useViewer((state) => state.open);
  const index = load.status === 'ready' ? load.index : undefined;
  const action = index && actionId ? index.actionsById.get(actionId) : undefined;
  const currentRow = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step is the cue to scroll.
  useEffect(() => {
    currentRow.current?.scrollIntoView({ block: 'nearest' });
  }, [step, actionId]);
  if (!index || !action) return null;
  const progress = pathProgress(index, action, step, open);

  const rows = [
    { name: action.name, args: entrySource(action), none: true, times: 1 },
    ...progress.stepEdges.map((edge, i) => {
      const args = (edge.args ?? []).map((arg) => arg.expr).join(', ');
      return {
        name: nameOnPath(index, action, edge.to),
        args: `${edge.await ? 'await ' : ''}${args}`.trim() || 'no arguments',
        none: args === '',
        times: progress.repeats[i] ?? 1,
      };
    }),
  ];

  return (
    <div role="tabpanel" aria-label="Path">
      <ol aria-label="Path" className="m-0 list-none p-2">
        {rows.map((row, i) => {
          const state = i < step ? 'done' : i === step ? 'current' : 'ahead';
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are the path's positions.
            <li key={i}>
              <button
                type="button"
                ref={state === 'current' ? currentRow : undefined}
                data-state={state === 'current' ? 'done' : state}
                {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}
                onClick={() => store.getState().goToStep(i)}
                className={`grid w-full scroll-mt-14 cursor-pointer grid-cols-[22px_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-lg p-2 text-left transition-colors duration-(--dur-fast) hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--current) ${
                  state === 'current' ? 'bg-filament-soft' : ''
                }`}
              >
                <span
                  className={`row-span-2 grid size-5.5 place-items-center rounded-full border font-mono text-[11px] font-medium ${
                    state === 'ahead'
                      ? 'border-line text-muted'
                      : 'border-filament bg-filament text-on-filament'
                  }`}
                >
                  {i === 0 ? 'in' : i}
                </span>
                <span className="flex min-w-0 items-baseline gap-1.5 font-mono text-[13px] font-medium">
                  <span className="truncate">{row.name}</span>
                  {row.times > 1 && (
                    <span className="flex-none text-[11px] font-normal text-muted">
                      ×{row.times}
                    </span>
                  )}
                </span>
                <span
                  className={`truncate font-mono text-[12px] ${row.none ? 'text-muted' : 'text-(--current)'}`}
                >
                  {row.args}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
