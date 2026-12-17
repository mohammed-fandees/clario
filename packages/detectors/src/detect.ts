import type { CallSite, DetectedEntry, EntryDetector, Graph, PackageInfo } from '@clario/core';
import { commander } from './commander.ts';
import { express } from './express.ts';
import { fallback } from './fallback.ts';
import { nodeBin } from './node-bin.ts';
import { script } from './script.ts';

/** Specific detectors first; `fallback` last, so it only adds what they missed. */
export const DEFAULT_DETECTORS: readonly EntryDetector[] = [
  nodeBin,
  express,
  commander,
  script,
  fallback,
];

export interface EntriesInput {
  graph: Graph;
  calls: readonly CallSite[];
  packageJson?: PackageInfo;
  programs?: readonly string[];
}

export function detectEntries(
  { graph, calls, packageJson, programs }: EntriesInput,
  detectors: readonly EntryDetector[] = DEFAULT_DETECTORS,
): DetectedEntry[] {
  const found = new Map<string, DetectedEntry>();
  for (const detector of detectors) {
    if (!detector.appliesTo(packageJson)) continue;
    const input = {
      graph,
      calls,
      found: [...found.values()],
      ...(programs ? { programs } : {}),
    };
    const detected = detector.detect(packageJson ? { ...input, packageJson } : input);
    for (const entry of detected) {
      found.set(`${entry.node}\0${JSON.stringify(entry.trigger)}`, entry);
    }
  }
  return [...found.values()].sort((a, b) => compare(a.node, b.node) || compare(a.name, b.name));
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
