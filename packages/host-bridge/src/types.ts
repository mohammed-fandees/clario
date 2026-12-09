import type { SourceSpan } from '@clario/schema';

/** A place in the analysed project. `file` is a project-relative path with forward slashes. */
export interface SourceRef {
  file: string;
  span?: SourceSpan;
}

/** A run of whole lines. `startLine` is 1-based. */
export interface SourceSnippet {
  file: string;
  startLine: number;
  text: string;
}

export interface ReadSourceOptions {
  /** Lines to include above and below the span. Defaults to 1. */
  context?: number;
}

/**
 * What the viewer needs from whatever hosts it. The browser build talks to the
 * `clario view` server; an editor extension can implement the same three calls.
 */
export interface HostBridge {
  /** The raw `.cgraph` JSON. The viewer validates it with `@clario/schema`. */
  loadGraph(): Promise<unknown>;
  readSource(ref: SourceRef, options?: ReadSourceOptions): Promise<SourceSnippet>;
  openInEditor(ref: SourceRef): Promise<void>;
}
