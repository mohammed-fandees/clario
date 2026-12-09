import type { CgraphAction, CgraphEdge } from '@clario/schema';
import type { GraphIndex } from '../data/graph.ts';

export interface PathProgress {
  /** The step the timeline is on, clamped to the action's steps. */
  step: number;
  /** The entry and every callee up to `step`, in the order they were reached. */
  reached: Set<string>;
  /** The node the path is on right now. */
  now: string;
  currentEdge: CgraphEdge | undefined;
  stepEdges: CgraphEdge[];
  /** The 1-based step that first reaches each node. */
  stepOf: Map<string, number>;
}

export function pathProgress(index: GraphIndex, action: CgraphAction, step: number): PathProgress {
  const stepEdges = action.steps.flatMap(({ edge }) => {
    const found = index.edgesById.get(edge);
    return found ? [found] : [];
  });
  const clamped = Math.max(0, Math.min(stepEdges.length, step));

  const stepOf = new Map<string, number>();
  for (const [i, edge] of stepEdges.entries()) if (!stepOf.has(edge.to)) stepOf.set(edge.to, i + 1);

  const reached = new Set([action.entry, ...stepEdges.slice(0, clamped).map((edge) => edge.to)]);
  const currentEdge = clamped > 0 ? stepEdges[clamped - 1] : undefined;

  return {
    step: clamped,
    reached,
    now: currentEdge?.to ?? action.entry,
    currentEdge,
    stepEdges,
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
