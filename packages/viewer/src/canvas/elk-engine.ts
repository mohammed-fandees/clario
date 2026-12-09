import type { ElkNode } from 'elkjs/lib/elk-api.js';

export interface LayoutEngine {
  layout: (graph: ElkNode) => Promise<ElkNode>;
}

let engine: Promise<LayoutEngine> | undefined;

async function create(): Promise<LayoutEngine> {
  // Node and other hosts without Worker (the unit tests) run the bundled build in-process.
  if (typeof Worker === 'undefined') {
    const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
    return new ELK();
  }
  const [{ default: ELK }, { default: ElkWorker }] = await Promise.all([
    import('elkjs/lib/elk-api.js'),
    import('elkjs/lib/elk-worker.min.js?worker'),
  ]);
  return new ELK({ workerFactory: () => new ElkWorker() });
}

/**
 * ELK is fetched on first use, so the shell paints before it downloads, and it runs in a
 * worker so a large action never freezes the page. A failed load is forgotten and retried.
 */
export function loadEngine(): Promise<LayoutEngine> {
  engine ??= create().catch((error: unknown) => {
    engine = undefined;
    throw error;
  });
  return engine;
}
