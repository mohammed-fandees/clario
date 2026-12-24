import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { assembleGraph, type DetectedEntry, derive, type PackageInfo } from '@clario/core';
import { detectEntries } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { CGRAPH_FORMAT, CGRAPH_FORMAT_VERSION, type CgraphDocument } from '@clario/schema';
import pkg from '../package.json' with { type: 'json' };
import { listPackages, packageFolders } from './alias.ts';
import { type ClarioConfig, loadConfig } from './config.ts';
import { discoverSources } from './discover.ts';
import { Failure, type Io } from './io.ts';

export const DEFAULT_OUT = 'project.cgraph';

function readPackageJson(root: string): PackageInfo | undefined {
  try {
    return JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as PackageInfo;
  } catch {
    return undefined;
  }
}

export interface Analysis {
  document: CgraphDocument;
  entries: DetectedEntry[];
}

/** The whole pipeline: discover, extract, link, detect entries, derive, assemble the document. */
export function analyzeFolder(
  root: string,
  generatedAt: string,
  config?: ClarioConfig,
  onSkip?: (file: string, reason: string) => void,
  onWarning?: (file: string, message: string) => void,
): Analysis {
  const settings = config ?? loadConfig(root);
  const files = discoverSources(root, settings, onSkip);
  if (files.length === 0) {
    throw new Failure(
      `No JavaScript or TypeScript files found in ${root}. Is this the right folder?`,
    );
  }

  const packageJson = readPackageJson(root);
  const result = jsAdapter.analyze({
    root,
    files,
    aliases: settings.aliases,
    ...(onSkip ? { onSkip } : {}),
    ...(onWarning ? { onWarning } : {}),
  });
  const graph = assembleGraph(result);
  const entries = detectEntries({
    graph,
    calls: result.calls,
    ...(result.programs ? { programs: result.programs } : {}),
    ...(packageJson ? { packageJson } : {}),
  });
  const derived = derive({ graph, entries, options: settings.derive });

  const languages = [...new Set(graph.modules.map((module) => module.language))].sort();
  const document: CgraphDocument = {
    format: CGRAPH_FORMAT,
    formatVersion: CGRAPH_FORMAT_VERSION,
    generator: { name: 'clario', version: pkg.version },
    project: {
      name: packageJson?.name || basename(root),
      languages,
      generatedAt,
      packages: listPackages(packageFolders(root, graph.modules)),
    },
    stats: {
      modules: graph.modules.length,
      nodes: derived.nodes.length,
      edges: derived.edges.length,
      actions: derived.actions.length,
      features: derived.features.length,
    },
    features: derived.features,
    actions: derived.actions,
    modules: graph.modules.map((module) => ({
      ...module,
      hash: `sha1:${createHash('sha1')
        .update(readFileSync(resolve(root, module.id)))
        .digest('hex')}`,
    })),
    nodes: derived.nodes,
    edges: derived.edges,
  };
  return { document, entries };
}

/** Tells the user which file was left out and why, one line each. */
export const reportSkipped =
  (io: Pick<Io, 'err'>) =>
  (file: string, reason: string): void =>
    io.err(`Skipped ${file}: ${reason}.\n`);

/** Tells the user about a file that was scanned but may be incomplete. */
export const reportWarning =
  (io: Pick<Io, 'err'>) =>
  (file: string, message: string): void =>
    io.err(`Warning: ${file} ${message}\n`);

/** `SOURCE_DATE_EPOCH` (reproducible-builds convention) wins over the clock. */
export function timestamp(io: Pick<Io, 'env' | 'now'>): string {
  const epoch = Number(io.env.SOURCE_DATE_EPOCH);
  const date =
    io.env.SOURCE_DATE_EPOCH && Number.isFinite(epoch) ? new Date(epoch * 1000) : io.now();
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export const serialize = (document: CgraphDocument): string =>
  `${JSON.stringify(document, null, 2)}\n`;

export interface ScanOutcome {
  out: string;
  document: CgraphDocument;
  /** True when the file on disk already held exactly this map. */
  unchanged: boolean;
}

/**
 * Scans `root` and writes the map to `out`. The only clock-dependent field is
 * `generatedAt`; when nothing else changed the existing file's value is kept, so a
 * repeat scan leaves the file byte-for-byte alone.
 */
export function scanFolder(
  root: string,
  out: string,
  io: Pick<Io, 'env' | 'now' | 'err'>,
): ScanOutcome {
  let { document } = analyzeFolder(
    root,
    timestamp(io),
    undefined,
    reportSkipped(io),
    reportWarning(io),
  );

  let previous: string | undefined;
  try {
    previous = readFileSync(out, 'utf8');
  } catch {
    previous = undefined;
  }
  if (previous !== undefined) {
    try {
      const stamp = (JSON.parse(previous) as CgraphDocument).project.generatedAt;
      const same = { ...document, project: { ...document.project, generatedAt: stamp } };
      if (serialize(same) === previous) document = same;
    } catch {
      // An unreadable old file is simply replaced.
    }
  }

  const text = serialize(document);
  if (previous === text) return { out, document, unchanged: true };
  if (existsSync(out) && statSync(out).isDirectory()) {
    throw new Failure(`Can't write the map to ${out}: it's a folder.`);
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  return { out, document, unchanged: false };
}
