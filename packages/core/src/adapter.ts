import type { CgraphEdge, CgraphModule, CgraphNode } from '@clario/schema';

export interface ProjectInput {
  /** Absolute path of the project root. Module ids are relative to it. */
  root: string;
  /** Source files to analyze: project-relative paths with forward slashes. */
  files: readonly string[];
  /**
   * Bundler aliases tsconfig doesn't know (Vite/webpack `resolve.alias`):
   * `{ "~": "src" }` maps `~/lib/store` to `src/lib/store`.
   */
  aliases?: Readonly<Record<string, string>>;
}

/** A module before the CLI adds its content hash. */
export type ModuleLinks = Pick<CgraphModule, 'id' | 'language' | 'imports' | 'exports'>;

/** An edge before `assembleGraph` gives it an id. */
export type EdgeDraft = Omit<CgraphEdge, 'id'>;

export interface AnalysisResult {
  modules: ModuleLinks[];
  nodes: CgraphNode[];
  edges: EdgeDraft[];
}

/** One language. Adding a language means one new package implementing this. */
export interface LanguageAdapter {
  readonly id: string;
  readonly extensions: readonly string[];
  analyze(input: ProjectInput): AnalysisResult;
}
