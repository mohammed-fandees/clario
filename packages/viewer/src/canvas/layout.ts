import type { ElkNode } from 'elkjs/lib/elk-api.js';
import { assignColumns } from './columns.ts';
import { loadEngine } from './elk-engine.ts';
import type { Point } from './route.ts';

export const NODE_WIDTH = 176;
export const NODE_HEIGHT = 58;

const PADDING = 24;
const COLUMN_GAP = 72;
const ROW_GAP = 26;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GraphLayout {
  width: number;
  height: number;
  columns: Map<string, number>;
  nodes: Map<string, Box>;
  /** Each edge as a polyline from the caller's right side to the callee's left side. */
  edges: Map<string, Point[]>;
}

export interface LayoutInput {
  entry: string;
  nodes: ReadonlyArray<{ id: string }>;
  edges: ReadonlyArray<{ id: string; from: string; to: string }>;
}

/**
 * Left-to-right layered layout. Columns are fixed by call depth through ELK's
 * partitioning, so a callee is always in the column after its caller; ELK orders the
 * rows (siblings follow call order) and routes edges around nodes.
 * Layout is a view concern: nothing here is written back to the .cgraph.
 */
export async function layoutGraph(input: LayoutInput): Promise<GraphLayout> {
  const edges = input.edges.filter((edge) => edge.from !== edge.to);
  const columns = assignColumns(
    input.entry,
    input.nodes.map((node) => node.id),
    edges,
  );

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.partitioning.activate': 'true',
      'elk.padding': `[top=${PADDING},left=${PADDING},bottom=${PADDING},right=${PADDING}]`,
      'elk.layered.spacing.nodeNodeBetweenLayers': String(COLUMN_GAP),
      'elk.spacing.nodeNode': String(ROW_GAP),
      'elk.spacing.edgeNode': '18',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
      // Columns and order are given above, so the work of finding better ones is wasted: five times
      // the time on a hundred cards, for the same drawing.
      'elk.layered.layering.strategy': 'LONGEST_PATH_SOURCE',
      'elk.layered.thoroughness': '1',
    },
    children: input.nodes.map((node) => ({
      id: node.id,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      layoutOptions: { 'elk.partitioning.partition': String(columns.get(node.id) ?? 0) },
    })),
    edges: edges.map((edge) => ({ id: edge.id, sources: [edge.from], targets: [edge.to] })),
  };

  const laidOut = await (await loadEngine()).layout(graph);

  const nodes = new Map<string, Box>();
  for (const child of laidOut.children ?? []) {
    nodes.set(child.id, {
      x: child.x ?? 0,
      y: child.y ?? 0,
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
    });
  }

  const routes = new Map<string, Point[]>();
  for (const edge of laidOut.edges ?? []) {
    const section = edge.sections?.[0];
    if (section)
      routes.set(edge.id, [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]);
  }

  const points = [...routes.values()].flat();
  const width = Math.max(laidOut.width ?? 0, ...points.map((p) => p.x + PADDING));
  const height = Math.max(laidOut.height ?? 0, ...points.map((p) => p.y + PADDING));

  return { width, height, columns, nodes, edges: routes };
}
