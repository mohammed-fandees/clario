import type { ReadSourceOptions, SourceRef } from './types.ts';

export const DEFAULT_CONTEXT = 1;

/** Line range for a ref, widened by `context`; `undefined` means the whole file. */
export function lineRange(
  ref: SourceRef,
  options: ReadSourceOptions = {},
): { from: number; to: number } | undefined {
  if (!ref.span) return undefined;
  const context = Math.max(0, options.context ?? DEFAULT_CONTEXT);
  return { from: Math.max(1, ref.span[0] - context), to: ref.span[2] + context };
}

/** Cuts a 1-based inclusive line range out of `text`, clamped to the file. */
export function sliceLines(
  text: string,
  from: number,
  to: number,
): { startLine: number; text: string } {
  const lines = text.split('\n');
  const startLine = Math.min(Math.max(1, from), lines.length + 1);
  return { startLine, text: lines.slice(startLine - 1, Math.max(startLine - 1, to)).join('\n') };
}
