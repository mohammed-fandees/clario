import type { CgraphEdge, CgraphModule, CgraphNode } from '@clario/schema';

/** What an adapter is busy with: reading and parsing files, then finding out who calls what. */
export type AnalysisStage = 'read' | 'link';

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
  /**
   * The text of a file as it should be read, for one that is not on disk or was different there:
   * a project as it was before a change. Undefined for the files to read from disk.
   */
  textOf?: (file: string) => string | undefined;
  /** Called for each file the adapter leaves out because it can't analyze it safely. */
  onSkip?: (file: string, reason: string) => void;
  /** Called for a file that is analyzed but may be incomplete, such as one with a syntax error. */
  onWarning?: (file: string, message: string) => void;
  /** Called often while the work goes on, with how much of the stage is done, from 0 to 1. */
  onProgress?: (stage: AnalysisStage, share: number) => void;
}

/** A module before the CLI adds its content hash. */
export type ModuleLinks = Pick<CgraphModule, 'id' | 'language' | 'imports' | 'exports'>;

/** An edge before `assembleGraph` gives it an id. */
export type EdgeDraft = Omit<CgraphEdge, 'id'>;

export type Position = [line: number, column: number];

/**
 * What an expression at a call site evaluates to, as far as static analysis can
 * tell. Detectors match on this instead of on language syntax.
 */
export type ValueRef =
  /** A variable, identified by where it is declared, with the value it was initialized to. */
  | { kind: 'binding'; binding: string; init?: ValueRef }
  /** A package export used as is: `program` from `import { program } from 'commander'`. */
  | { kind: 'package'; target: string }
  /** The result of another call, for chains such as `program.command('add').action(fn)`. */
  | { kind: 'call'; site: CallSite }
  /**
   * `loads` is set when all it does is import a file: the export it gives, `() => import('./page')`.
   * `file` is that file, for a library that reads exports of it by name.
   * `returns` is the function an inline one gives back, and `gives` the object.
   */
  | {
      kind: 'function';
      node: string;
      loads?: ValueRef;
      file?: string;
      returns?: string;
      gives?: ValueRef;
    }
  /** A constant string. Parts only known at runtime stay as written: `${config.prefix}/users`. */
  | { kind: 'string'; value: string }
  | { kind: 'list'; items: ValueRef[] }
  /** An object literal, or the props of an element. What is spread into it is left out. */
  | { kind: 'object'; props: Readonly<Record<string, ValueRef>> }
  /** What the function `node` is given as its argument number `index`. */
  | { kind: 'parameter'; node: string; index: number }
  | { kind: 'unknown'; text: string };

/** Every call in the project, resolved or not: the raw material for entry detectors. */
export interface CallSite {
  module: string;
  /** Node making the call (a function, or the module's `<module>` node). */
  owner: string;
  /** Structural label: `router.post`, `program.command().action`. */
  callee: string;
  /** Last property name of a member call: `post` in `router.post(...)`. */
  method?: string;
  /** Node id the call resolves to, project or external (`pkg:express#Router`). */
  target?: string;
  /** The object a member call is made on. */
  receiver?: ValueRef;
  args: ValueRef[];
  /** What the project function it calls returns, when that can be told. */
  result?: ValueRef;
  /** Markup, `<Dialog onSave={save} />`: its only argument is an object with the props. */
  element?: true;
  /** What is called or rendered, when its name leads to no function: `const Page = memo(View)`. */
  callable?: ValueRef;
  /** The props of an element as written, for an edge a plugin draws. */
  written?: NonNullable<EdgeDraft['args']>;
  /** The type of the receiver, named by where it is declared, when that can be told. */
  receiverType?: string;
  /**
   * Functions it hands over that nothing in the project is seen running. The adapter guesses the
   * caller runs them, with an `invokes` edge each; a plugin that knows better claims the call.
   */
  handed?: HandedFunction[];
  at: Position;
}

export interface HandedFunction {
  node: string;
  /** Which argument it is, or is inside. */
  argument: number;
  /** The prop it is given as, for an element. */
  prop?: string;
  at: Position;
}

export interface AnalysisResult {
  modules: ModuleLinks[];
  nodes: CgraphNode[];
  edges: EdgeDraft[];
  calls: CallSite[];
  /** The function behind each export that has one, by module: also one another file defines. */
  exported?: Record<string, Record<string, string>>;
  /** Modules that run as a program when started directly (a shebang, or a main-module check). */
  programs?: string[];
  /** Modules that do something when they are loaded, besides declaring things. */
  active?: string[];
}

/** Something declared at the top of a file that is no function: a constant, a class, an enum. */
export interface Declaration {
  names: string[];
  /** Inclusive 1-based lines. */
  lines: [start: number, end: number];
  text: string;
}

/** A call made when a file is loaded, as text that changes only when what it sets up does. */
export interface SetupCall {
  /** Without layout, comments or the bodies of the functions it is given. */
  text: string;
  /** Inclusive 1-based lines. */
  lines: [start: number, end: number];
  /** Its result is kept or exported, so it may just make a value. */
  isValue?: true;
}

/** What a language's projects look like on disk. */
export interface ProjectLayout {
  /** The file that makes a folder a package: `package.json`. */
  readonly manifest: string;
  /** Installed code and tool output, skipped wherever they are. */
  readonly skippedFolders: readonly string[];
  /** Folders skipped only beside a manifest, since deeper they are usually source, and what they hold. */
  readonly besideManifest: Readonly<Record<string, string>>;
  /** Gitignore-style patterns for files that aren't part of how the product runs. */
  readonly excludes: readonly string[];
  /** The module other packages get when they import this one, relative to its folder. */
  readonly entryModule: RegExp;
  /** The package's name, from the text of its manifest. */
  packageName(manifest: string): string | undefined;
}

/**
 * One language: all of what Clario knows about it. Adding one means a package that implements
 * this, and a line in the CLI's `LANGUAGES`.
 */
export interface LanguageAdapter {
  readonly id: string;
  readonly extensions: readonly string[];
  readonly layout: ProjectLayout;
  /** What a file declares at its top level besides functions. */
  declarations(file: string, text: string): Declaration[];
  /** The calls a file makes at its top level, to tell what a change sets up differently. */
  setup(file: string, text: string): SetupCall[];
  analyze(input: ProjectInput): AnalysisResult;
}
