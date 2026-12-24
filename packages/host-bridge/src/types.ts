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

/** How the map compares with the code it was made from. Paths are project-relative. */
export interface MapStatus {
  /** Changes whenever the map is written again. */
  version: string;
  changed: string[];
  added: string[];
  removed: string[];
}

/**
 * What the viewer needs from whatever hosts it. The browser build talks to the
 * `clario view` server; an editor extension can implement the same calls.
 */
export interface HostBridge {
  /**
   * The raw `.cgraph` JSON. The viewer validates it with `@clario/schema`. A host that can tell
   * how much has arrived calls `onProgress` with it, from 0 to 1.
   */
  loadGraph(onProgress?: (share: number) => void): Promise<unknown>;
  readSource(ref: SourceRef, options?: ReadSourceOptions): Promise<SourceSnippet>;
  openInEditor(ref: SourceRef): Promise<void>;
  /** Asked again every few seconds. Rejects when the host can't tell. */
  mapStatus(): Promise<MapStatus>;
}
