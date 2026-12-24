import type { CgraphAction } from '@clario/schema';
import { KindIcon } from './kind-icon.tsx';
import { nodeLabel } from './labels.ts';
import type { Box } from './layout.ts';
import type { NodeState } from './path-state.ts';
import type { ScopeNode } from './scope.ts';

interface FoldButtonProps {
  name: string;
  callees: number;
  open: boolean;
  box: Box;
  onToggle: () => void;
}

export const foldLabel = (name: string, callees: number, open: boolean): string =>
  open
    ? `Hide the calls from ${name}`
    : `Show ${callees} ${callees === 1 ? 'call' : 'calls'} from ${name}`;

/** Sits on the lower edge of a card, where its calls leave from. */
export function FoldButton({ name, callees, open, box, onToggle }: FoldButtonProps) {
  const label = foldLabel(name, callees, open);
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={open}
      title={label}
      onClick={onToggle}
      style={{ left: box.x + box.width - 44, top: box.y + box.height - 11 }}
      className="absolute grid h-5.5 min-w-9 cursor-pointer place-items-center rounded-full border border-line bg-raised px-1.5 font-mono text-[11px] text-text transition-colors duration-(--dur-fast) hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
    >
      {open ? '−' : `+${callees}`}
    </button>
  );
}

interface SmallerButtonProps {
  name: string;
  count: number;
  shown: boolean;
  box: Box;
  onToggle: () => void;
}

/** On a card that calls a great many: brings in the ones that do little, or puts them away. */
export function SmallerButton({ name, count, shown, box, onToggle }: SmallerButtonProps) {
  const label = `${shown ? 'Hide' : 'Show'} ${count} smaller calls from ${name}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onToggle}
      style={{ left: box.x + box.width - 128, top: box.y + box.height - 11, width: 80 }}
      className="absolute grid h-5.5 cursor-pointer place-items-center rounded-full border border-line bg-raised font-mono text-[11px] text-text transition-colors duration-(--dur-fast) hover:border-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
    >
      {shown ? 'fewer' : `${count} more`}
    </button>
  );
}

interface EnterButtonProps {
  name: string;
  steps: number;
  box: Box;
  onEnter: () => void;
}

/** On a card that stands for a view: the way in. */
export function EnterButton({ name, steps, box, onEnter }: EnterButtonProps) {
  const label = `Open ${name}, ${steps} steps`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onEnter}
      style={{ left: box.x + box.width - 74, top: box.y + box.height - 11, width: 66 }}
      className="absolute flex h-5.5 cursor-pointer items-center justify-center gap-1 rounded-full border border-filament bg-raised font-mono text-[11px] text-filament-text transition-colors duration-(--dur-fast) hover:bg-filament-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--current)"
    >
      Open {steps > 999 ? '999+' : steps}
    </button>
  );
}

interface NodeCardProps {
  scoped: ScopeNode;
  box: Box;
  column: number;
  state: NodeState;
  step: number | undefined;
  entryOf: CgraphAction | undefined;
  onSelect: (id: string) => void;
}

const TONE: Record<NodeState['tone'], string> = {
  lit: 'border-filament bg-surface',
  ahead: 'border-line bg-surface opacity-70',
  out: 'border-line border-dashed bg-surface opacity-[0.18]',
};

export function NodeCard({ scoped, box, column, state, step, entryOf, onSelect }: NodeCardProps) {
  const { node } = scoped;
  const label = nodeLabel(node, entryOf);

  return (
    <button
      type="button"
      data-node-id={node.id}
      data-column={column}
      data-tone={state.tone}
      data-now={state.now}
      data-selected={state.selected}
      title={`${label.name}\n${label.owner}`}
      onClick={() => onSelect(node.id)}
      style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
      className={`node absolute flex cursor-pointer flex-col justify-center gap-0.5 rounded-lg border px-3 text-left text-text ${TONE[state.tone]} ${state.now ? 'border-(color:--current)! shadow-[0_0_0_1px_var(--current)]' : ''} ${state.selected ? 'outline-2 outline-offset-2 outline-text' : ''}`}
    >
      <span data-line="name" className="flex items-center gap-1.5">
        <span className={state.tone === 'lit' ? 'text-filament-text' : 'text-muted'}>
          <KindIcon kind={node.kind} />
        </span>
        <span data-name className="min-w-0 flex-1 truncate font-mono text-[13px] font-medium">
          {label.name}
        </span>
        {step !== undefined && (
          <span
            data-step
            className={`rounded px-1.5 font-mono text-[11px] leading-[18px] ${state.tone === 'lit' ? 'bg-filament-soft text-filament-text' : 'bg-raised text-muted'}`}
          >
            {step}
          </span>
        )}
      </span>
      <span data-line="owner" className="truncate pl-5 text-[12px] text-muted">
        {label.owner}
      </span>
    </button>
  );
}
