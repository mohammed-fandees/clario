import type { CgraphAction } from '@clario/schema';
import type { CallSite } from './adapter.ts';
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
  /** Functions that run before `node` and hand over to it, in order: a route's middleware. */
  before?: readonly string[];
}

export interface DetectInput {
  graph: Graph;
  calls: readonly CallSite[];
  packageJson?: PackageInfo;
  /** Modules the adapter found to be programs: files meant to be started directly. */
  programs?: readonly string[];
  /** Entries earlier detectors found, so fallbacks can skip them. */
  found: readonly DetectedEntry[];
}

export interface EntryDetector {
  readonly id: string;
  appliesTo(packageJson: PackageInfo | undefined): boolean;
  detect(input: DetectInput): DetectedEntry[];
}
