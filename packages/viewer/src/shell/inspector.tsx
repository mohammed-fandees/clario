import { type CgraphAction, type CgraphView, edgeBehavior } from '@clario/schema';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { qualifiedName } from '../canvas/labels.ts';
import { foldLabel } from '../canvas/node-card.tsx';
import { pathProgress } from '../canvas/path-state.ts';
import { startOf } from '../data/chain.ts';
import { callsOnPath, OPEN_LIMIT } from '../data/folding.ts';
import { pathSteps } from '../data/steps.ts';
import { pathOf } from '../data/views.ts';
import { useBridge } from '../host/bridge-context.tsx';
import { CodeView } from '../inspector/code-view.tsx';
import {
  describeCall,
  describeNode,
  entrySource,
  looseAction,
  type NodeDetails,
  nameOnPath,
  type RelatedNode,
} from '../inspector/describe.ts';
import { useViewer, useViewerStore } from '../state/context.tsx';
import type { InspectorTab } from '../state/store.ts';

const MAX_ALSO = 5;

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
  const viewMode = useViewer((state) => state.viewMode);
  const action = index && pathOf(index, actionId, viewMode);
  const progress = index && action ? pathProgress(index, action, step, open) : undefined;
  const node = !action && picked ? index?.nodesById.get(picked) : undefined;
  const loose = index && node && describeNode(index, looseAction(index, node), node.id);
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
        loose ? (
          <StepPanel details={loose} backTo={null} elsewhere={null} view={undefined} also={[]} />
        ) : (
          <p className="m-0 px-4 py-4 text-[13px] text-muted">{EMPTY}</p>
        )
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
              also={(picked ?? progress.now) === action.entry ? (action.also ?? []) : []}
              view={
                viewMode === 'split' && (picked ?? progress.now) !== action.entry
                  ? index.viewsByEntry.get(picked ?? progress.now)
                  : undefined
              }
              backTo={picked && picked !== progress.now ? progress.step : null}
              elsewhere={
                picked && !action.nodes.includes(picked)
                  ? (index.pathsByNode.get(picked) ?? []).flatMap(
                      (id) => index.pathsById.get(id) ?? [],
                    )
                  : null
              }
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

interface StepPanelProps {
  details: NodeDetails | undefined;
  /** The step to return to when another function than the current one is shown. */
  backTo: number | null;
  /** For a function that is not on this path: the actions that do run it. */
  elsewhere: CgraphAction[] | null;
  /** The view this function starts, when the path stops at it. */
  view: CgraphView | undefined;
  /** Other functions that start the same action. */
  also: readonly string[];
}

const LINK =
  'cursor-pointer rounded text-left text-text underline decoration-line underline-offset-3 transition-colors duration-(--dur-fast) hover:decoration-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)';

/** What the longer labels on a function mean, for someone who has not read the docs. */
const CHIP_HINT: Record<string, string> = {
  certain: 'Clario is sure this call happens',
  likely: 'Clario is fairly sure about this call',
  guess: 'Clario is guessing about this call',
  unknown: "Clario can't tell where this call goes",
  entry: 'An action starts here',
  utility: 'A small shared helper, left out of paths',
};

/** Handlers that do the same are one action, so the list says which they are. */
function AlsoStarts({ ids }: { ids: readonly string[] }) {
  const load = useViewer((state) => state.load);
  const selectNode = useViewer((state) => state.selectNode);
  const [all, setAll] = useState(false);
  if (load.status !== 'ready') return null;
  const nodes = ids.flatMap((id) => load.index.nodesById.get(id) ?? []);
  const shown = all ? nodes : nodes.slice(0, MAX_ALSO);
  return (
    <section className={SECTION}>
      <h3 className={HEADING}>
        Also started by {ids.length} {ids.length === 1 ? 'other' : 'others'} that do the same
      </h3>
      <ul aria-label="Also started by" className="m-0 flex list-none flex-col gap-1.5 p-0">
        {shown.map((node) => (
          <li key={node.id} className="flex items-baseline justify-between gap-3">
            <button
              type="button"
              onClick={() => selectNode(node.id)}
              className={`${LINK} min-w-0 truncate font-mono text-[12.5px]`}
            >
              {qualifiedName(node)}
            </button>
            <span className="flex-none font-mono text-[12px] text-muted">
              line {node.span?.[0]}
            </span>
          </li>
        ))}
      </ul>
      {nodes.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className={`${LINK} mt-2 text-[13px]`}>
          Show all {nodes.length}
        </button>
      )}
    </section>
  );
}

function StepPanel({ details, backTo, elsewhere, view, also }: StepPanelProps) {
  const status = useViewer((state) => state.mapStatus);
  const store = useViewerStore();
  if (!details) return null;
  const { received, calls, callers, from } = details;
  const { selectNode, selectAction, enterView } = store.getState();

  return (
    <div role="tabpanel" aria-label="Step">
      {backTo !== null && (
        <div className="flex flex-col gap-2 border-b border-line bg-raised px-4 py-2.5 text-[13px] text-muted">
          <button type="button" onClick={() => selectNode(null)} className={LINK}>
            Back to {backTo === 0 ? 'the start' : `step ${backTo}`}
          </button>
          {elsewhere && (
            <p className="m-0">
              {elsewhere.length === 0
                ? 'Not on this path, and no action is known to run it.'
                : 'Not on this path. It runs in '}
              {elsewhere.slice(0, MAX_ELSEWHERE).map((action, i) => (
                <span key={action.id}>
                  {i > 0 && ', '}
                  <button
                    type="button"
                    onClick={() => {
                      selectAction(action.id);
                      selectNode(details.node.id);
                    }}
                    className={`${LINK} font-mono text-[12.5px]`}
                  >
                    {action.name}
                  </button>
                </span>
              ))}
              {elsewhere.length > MAX_ELSEWHERE && ` and ${elsewhere.length - MAX_ELSEWHERE} more`}
            </p>
          )}
        </div>
      )}
      <div className="border-b border-line px-4 pt-4 pb-3">
        <h2 className="m-0 font-mono text-[17px] font-medium wrap-break-word">{details.title}</h2>
        <p className="m-0 mt-1 font-mono text-[12px] wrap-break-word text-muted">{details.place}</p>
        {from && (
          <p className="m-0 mt-1.5 text-[13px] text-muted">
            Called from{' '}
            <button
              type="button"
              aria-label={`${from.name}${linesLabel(from.lines) && `, ${linesLabel(from.lines)}`}`}
              onClick={() => selectNode(from.nodeId)}
              className={`${LINK} font-mono text-[12.5px] wrap-anywhere`}
            >
              {from.name}
            </button>{' '}
            {from.lines.length > 0 && `at ${linesLabel(from.lines)}`}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {details.chips.map((chip) => (
            <span
              key={chip}
              title={CHIP_HINT[chip]}
              className="rounded border border-line px-1.5 font-mono text-[11px] text-muted"
            >
              {chip}
            </span>
          ))}
        </div>
      </div>

      {view && (
        <div className={`${SECTION} flex items-center justify-between gap-3 text-[13px]`}>
          <span className="text-muted">A view of its own, {view.steps.length} steps.</span>
          <button
            type="button"
            onClick={() => enterView(view.entry)}
            className="flex-none cursor-pointer rounded-lg border border-filament bg-raised px-2.5 py-1 text-[12px] text-filament-text transition-colors duration-(--dur-fast) hover:bg-filament-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
          >
            Open view
          </button>
        </div>
      )}

      {also.length > 0 && <AlsoStarts ids={also} />}

      {received.rows.length > 0 && (
        <section className={SECTION}>
          <h3 className={HEADING}>{received.heading}</h3>
          <dl className="m-0 grid grid-cols-[fit-content(45%)_minmax(0,1fr)] gap-x-3 gap-y-1.5 font-mono text-[12.5px]">
            {received.rows.map((row) => (
              <div key={row.label} className="contents">
                <dt className="wrap-anywhere text-(--current)">{row.label}</dt>
                <dd className="m-0 wrap-anywhere">
                  {row.value === null || row.value === row.label ? (
                    <span className="font-sans text-muted">
                      {row.value === null ? received.missing : 'passed as is'}
                    </span>
                  ) : (
                    row.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {calls.length > 0 && <Related title="Calls, in order" items={calls} onPick={selectNode} />}

      {details.source ? (
        <section className={SECTION}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="m-0 text-[12px] font-medium text-muted">Code</h3>
            <OpenInEditor details={details} />
          </div>
          {status?.changed.includes(details.source.file) && (
            <p className="m-0 mb-2 text-[12px] text-filament-text">
              This file changed after the scan, so lines may be off.
            </p>
          )}
          <CodeView
            // A new map can keep a function's place while its code changed.
            key={status?.version}
            file={details.source.file}
            span={details.source.span}
            callLines={details.callLines}
          />
        </section>
      ) : (
        <section className={SECTION}>
          <p className="m-0 text-[13px] text-pretty text-muted">
            {details.packageName
              ? `Code from the ${details.packageName} package. Clario maps your code and stops at package boundaries.`
              : 'This file makes calls whose target is only known when the code runs, such as a function picked by name or passed in from outside.'}
          </p>
        </section>
      )}

      {callers.length > 0 && <Related title="Called by" items={callers} onPick={selectNode} />}
    </div>
  );
}

const MAX_ELSEWHERE = 3;
const MAX_RELATED = 8;
const MAX_LINES = 3;

/** `line 12`, `lines 12, 15`, or how many there are once a list would be longer than it is useful. */
const linesLabel = (lines: readonly number[]): string =>
  lines.length === 0
    ? ''
    : lines.length === 1
      ? `line ${lines[0]}`
      : lines.length <= MAX_LINES
        ? `lines ${lines.join(', ')}`
        : `${lines.length} times`;

function Related({
  title,
  items,
  onPick,
}: {
  title: string;
  items: RelatedNode[];
  onPick: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, MAX_RELATED);
  return (
    <section className={SECTION}>
      <h3 className={HEADING}>{title}</h3>
      <ul aria-label={title} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {shown.map((item) => (
          <li key={item.nodeId}>
            <button
              type="button"
              onClick={() => onPick(item.nodeId)}
              className="-mx-2 flex w-[calc(100%+16px)] cursor-pointer justify-between gap-2.5 rounded-md px-2 py-1.5 text-left font-mono text-[12.5px] transition-colors duration-(--dur-fast) hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--current)"
            >
              <span className="min-w-0 wrap-anywhere">{item.name}</span>
              <span className="whitespace-nowrap text-muted">
                {item.await && 'await · '}
                {linesLabel(item.lines)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className={`${LINK} mt-1.5 text-[13px]`}>
          Show all {items.length}
        </button>
      )}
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
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={open}
        className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-raised px-2.5 py-1 text-[12px] transition-colors duration-(--dur-fast) hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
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
  const viewMode = useViewer((state) => state.viewMode);
  const action = index && pathOf(index, actionId, viewMode);
  const currentRow = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step is the cue to scroll.
  useEffect(() => {
    currentRow.current?.scrollIntoView({ block: 'nearest' });
  }, [step, actionId]);
  if (!index || !action) return null;
  const progress = pathProgress(index, action, step, open);

  const names = [startOf(index, action), ...progress.stepEdges.map((edge) => edge.to)];
  const calls = callsOnPath(index, action);
  const isLong = pathSteps(index, action).length > OPEN_LIMIT;

  return (
    <div role="tabpanel" aria-label="Path">
      <ol aria-label="Path" className="m-0 list-none p-2">
        {names.map((id, i) => {
          const state = i < step ? 'done' : i === step ? 'current' : 'ahead';
          const edge = progress.stepEdges[i - 1];
          const depth = progress.depths[i - 1] ?? 0;
          const times = progress.repeats[i - 1] ?? 1;
          const lost = edge && edgeBehavior(edge.kind).lost ? edge.via : undefined;
          const name = lost ?? nameOnPath(index, action, id);
          const { args, note } = edge ? describeCall(edge) : { note: entrySource(action) };
          const callees = new Set((calls.get(id) ?? []).map((call) => call.to)).size;
          const isOpen = open.has(id);
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: rows are the path's positions.
              key={i}
              data-depth={depth}
              className="relative"
              style={{ paddingLeft: Math.min(depth, MAX_INDENT) * INDENT }}
            >
              {Array.from({ length: Math.min(depth, MAX_INDENT) }, (_, level) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: one guide line per level.
                  key={level}
                  aria-hidden="true"
                  className="absolute inset-y-0 border-l border-line"
                  style={{ left: level * INDENT + 18 }}
                />
              ))}
              <button
                type="button"
                ref={state === 'current' ? currentRow : undefined}
                data-state={state === 'current' ? 'done' : state}
                {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}
                onClick={() => store.getState().goToStep(i)}
                title={args ? `${name}(${args})` : name}
                className={`relative grid w-full scroll-mt-14 cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-lg p-2 text-left transition-colors duration-(--dur-fast) hover:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--current) ${
                  state === 'current' ? 'bg-filament-soft' : ''
                } ${isLong && callees > 0 ? 'pr-13' : ''}`}
              >
                <span
                  className={`row-span-2 grid h-5.5 min-w-5.5 place-items-center rounded-full border px-1 font-mono text-[11px] font-medium ${
                    state === 'ahead'
                      ? 'border-line bg-surface text-muted'
                      : 'border-filament bg-filament text-on-filament'
                  }`}
                >
                  {i === 0 ? 'in' : i}
                </span>
                <span className="flex min-w-0 items-baseline gap-1.5 font-mono text-[13px] font-medium">
                  <span className="truncate">{name}</span>
                  {times > 1 && (
                    <span className="flex-none text-[11px] font-normal text-muted">×{times}</span>
                  )}
                </span>
                <span className="flex min-w-0 items-baseline gap-1.5 text-[12px] text-muted">
                  {edge?.await && (
                    <span className="flex-none rounded border border-line px-1 font-mono text-[10.5px]">
                      await
                    </span>
                  )}
                  {args ? (
                    <span className="truncate font-mono text-(--current)">{args}</span>
                  ) : (
                    <span className="truncate">{note}</span>
                  )}
                </span>
              </button>
              {isLong && callees > 0 && (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={foldLabel(name, callees, isOpen)}
                  title={foldLabel(name, callees, isOpen)}
                  onClick={() => store.getState().toggleNode(id)}
                  className="absolute right-1.5 top-2 grid h-5.5 min-w-9 cursor-pointer place-items-center rounded-full border border-line bg-raised px-1.5 font-mono text-[11px] text-text transition-colors duration-(--dur-fast) hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
                >
                  {isOpen ? '−' : `+${callees}`}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const INDENT = 14;
/** Deeper levels keep this indent, so names still have room in a narrow panel. */
const MAX_INDENT = 8;
