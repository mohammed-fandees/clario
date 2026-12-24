import type { CgraphAction, CgraphEdge } from '@clario/schema';
import { startOf } from '../data/chain.ts';
import type { Open } from '../data/folding.ts';
import type { GraphIndex } from '../data/graph.ts';
import { pathSteps } from '../data/steps.ts';

export interface PathProgress {
  /** The step the timeline is on, clamped to the action's steps. */
  step: number;
  /** Where the path begins and every callee up to `step`, in the order they were reached. */
  reached: Set<string>;
  /** The node the path is on right now. */
  now: string;
  currentEdge: CgraphEdge | undefined;
  stepEdges: CgraphEdge[];
  /** How many calls each step stands for; above 1 when the same call repeats back to back. */
  repeats: number[];
  /** How many calls deep each step is. */
  depths: number[];
  /** The 1-based step every edge of the path belongs to, repeated calls included. */
  stepOfEdge: Map<string, number>;
  /** The 1-based step that first reaches each node. */
  stepOf: Map<string, number>;
}

export function pathProgress(
  index: GraphIndex,
  action: CgraphAction,
  step: number,
  open?: Open,
): PathProgress {
  const steps = pathSteps(index, action, open);
  const stepEdges = steps.map((s) => s.edge);
  const clamped = Math.max(0, Math.min(stepEdges.length, step));

  const stepOf = new Map<string, number>();
  for (const [i, edge] of stepEdges.entries()) if (!stepOf.has(edge.to)) stepOf.set(edge.to, i + 1);

  const stepOfEdge = new Map(
    steps.flatMap((s, i) => s.edges.map((edge) => [edge.id, i + 1] as const)),
  );

  const start = startOf(index, action);
  const reached = new Set([start, ...stepEdges.slice(0, clamped).map((edge) => edge.to)]);
  const currentEdge = clamped > 0 ? stepEdges[clamped - 1] : undefined;

  return {
    step: clamped,
    reached,
    now: currentEdge?.to ?? start,
    currentEdge,
    stepEdges,
    repeats: steps.map((s) => s.count),
    depths: steps.map((s) => s.depth),
    stepOfEdge,
    stepOf,
  };
}

export type NodeTone = 'lit' | 'ahead' | 'out';

export interface NodeState {
  tone: NodeTone;
  now: boolean;
  selected: boolean;
}

export function nodeState(params: {
  id: string;
  inAction: boolean;
  reached: ReadonlySet<string>;
  now: string;
  selected: string | null;
}): NodeState {
  const { id, inAction, reached } = params;
  const tone: NodeTone = !inAction ? 'out' : reached.has(id) ? 'lit' : 'ahead';
  return { tone, now: params.now === id, selected: params.selected === id };
}

export type EdgeTone = 'done' | 'ahead' | 'out';
export type EdgeColor = 'filament' | 'muted' | 'danger';

export interface EdgeLook {
  dash: string;
  color: EdgeColor;
  width: number;
  opacity: number;
}

const OPACITY: Record<EdgeTone, number> = { done: 1, ahead: 0.5, out: 0.18 };

/** Colour and thickness say where the path is; the dash says how sure the call is. */
export function edgeLook(params: {
  edge: Pick<CgraphEdge, 'confidence'>;
  tone: EdgeTone;
  toNoise: boolean;
}): EdgeLook {
  const { edge, tone, toNoise } = params;
  const dotted = toNoise || edge.confidence === 'guess' || edge.confidence === 'unknown';
  const dash = dotted ? '1 6' : edge.confidence === 'likely' ? '8 5' : '';
  const color: EdgeColor =
    tone === 'done' ? 'filament' : edge.confidence === 'unknown' ? 'danger' : 'muted';
  return { dash, color, width: tone === 'done' ? 2.5 : 1.5, opacity: OPACITY[tone] };
}
