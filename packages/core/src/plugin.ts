import type { CgraphAction } from '@clario/schema';
import type { CallSite, EdgeDraft } from './adapter.ts';
import type { Graph } from './graph.ts';

export type Trigger = CgraphAction['trigger'];

/** The parts of package.json entry detectors read. */
export interface PackageInfo {
  name?: string;
  bin?: string | Readonly<Record<string, string>>;
  dependencies?: Readonly<Record<string, string>>;
  devDependencies?: Readonly<Record<string, string>>;
  peerDependencies?: Readonly<Record<string, string>>;
}

/** A place where execution starts: the node that runs, and what makes it run. */
export interface DetectedEntry {
  node: string;
  /** Human label: `POST /auth/login`, `add`, `format`. */
  name: string;
  trigger: Trigger;
  /** Other functions that start the same thing: ten fields whose `onChange` all call `patch`. */
  also?: readonly string[];
  /** Functions that run before `node` and hand over to it, in order: a route's middleware. */
  before?: readonly string[];
}

export interface DetectInput {
  graph: Graph;
  calls: readonly CallSite[];
  packageJson?: PackageInfo;
  /** The function behind each export that has one, by module and name. */
  exported?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Modules the adapter found to be programs: files meant to be started directly. */
  programs?: readonly string[];
  /** Modules that do something when they are loaded, besides declaring things. */
  active?: readonly string[];
  /** Entries earlier plugins found, so fallbacks can skip them. */
  found: readonly DetectedEntry[];
}

export interface LinkInput {
  graph: Graph;
  calls: readonly CallSite[];
}

/** A call whose handed-over functions a plugin accounts for: all of them, or those in one argument. */
export interface Claim {
  site: CallSite;
  argument?: number;
}

export interface Links {
  /** What runs what, as far as the plugin knows. */
  edges: EdgeDraft[];
  /** Calls the adapter's guess is taken back for. */
  claims?: Claim[];
}

/**
 * What Clario knows about one library or platform convention, and nothing else does. It reads
 * facts and gives back facts: edges between functions, and places where execution starts.
 */
export interface Plugin {
  readonly id: string;
  /** Packages it is about; it runs when a scanned file imports one. Left out, it always runs. */
  readonly packages?: readonly string[];
  /** Runs before any `detect`, so entries are found on the finished graph. */
  link?(input: LinkInput): Links;
  detect?(input: DetectInput): DetectedEntry[];
  /** Functions a reader takes for a part of their own, such as a component: long paths split there. */
  boundaries?(input: LinkInput): string[];
}
