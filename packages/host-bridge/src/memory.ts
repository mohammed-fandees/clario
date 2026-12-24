import { HostBridgeError } from './errors.ts';
import { lineRange, sliceLines } from './lines.ts';
import type { HostBridge, MapStatus } from './types.ts';

export interface MemoryBridgeOptions {
  graph: unknown;
  /** File contents by project-relative path. */
  sources?: Readonly<Record<string, string>>;
  onOpen?: (target: { file: string; line: number }) => void;
  /** Up to date when left out. */
  status?: () => MapStatus;
}

/** A bridge that serves everything from memory. For tests, demos and embedding. */
export function createMemoryBridge({
  graph,
  sources = {},
  onOpen,
  status = () => ({ version: '1', changed: [], added: [], removed: [] }),
}: MemoryBridgeOptions): HostBridge {
  return {
    loadGraph: async () => graph,

    async readSource(ref, options) {
      const text = sources[ref.file];
      if (text === undefined) throw new HostBridgeError('not-found', `No source for ${ref.file}`);
      const range = lineRange(ref, options);
      if (!range) return { file: ref.file, startLine: 1, text };
      return { file: ref.file, ...sliceLines(text, range.from, range.to) };
    },

    async openInEditor(ref) {
      onOpen?.({ file: ref.file, line: ref.span?.[0] ?? 1 });
    },

    mapStatus: async () => status(),
  };
}
