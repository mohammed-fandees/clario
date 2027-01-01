import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { type DetectedEntry, derive, type PackageInfo } from '@clario/core';
import { runPlugins } from '@clario/detectors';
import { CGRAPH_FORMAT, CGRAPH_FORMAT_VERSION, type CgraphDocument } from '@clario/schema';
import pkg from '../package.json' with { type: 'json' };
import { listPackages, packageFolders } from './alias.ts';
import { type ClarioConfig, loadConfig } from './config.ts';
import { discoverSources } from './discover.ts';
import { Failure, type Io } from './io.ts';
import { analyzeFiles } from './languages.ts';
import { createProgress, type Stage } from './progress.ts';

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

/** What to tell while the work goes on. */
export interface Listener {
  onSkip?: (file: string, reason: string) => void;
  onWarning?: (file: string, message: string) => void;
  onProgress?: (stage: Stage, share?: number) => void;
}

/** A project as it was: the files it had, and the text of those that are not like that on disk. */
export interface Earlier {
  files: readonly string[];
  textOf: (file: string) => string | undefined;
}

/** The whole pipeline: discover, extract, link, detect entries, derive, assemble the document. */
export function analyzeFolder(
  root: string,
  generatedAt: string,
  config?: ClarioConfig,
  listener: Listener = {},
  earlier?: Earlier,
): Analysis {
  const settings = config ?? loadConfig(root);
  const files = earlier?.files ?? discoverSources(root, settings, listener.onSkip);
  if (files.length === 0) {
    throw new Failure(
      `No JavaScript or TypeScript files found in ${root}. Is this the right folder?`,
    );
  }

  const packageJson = readPackageJson(root);
  const analyzed = analyzeFiles({
    root,
    files,
    aliases: settings.aliases,
    ...(earlier ? { textOf: earlier.textOf } : {}),
    ...listener,
  });
  listener.onProgress?.('derive');
  const { graph, entries, boundaries } = runPlugins({
    ...analyzed,
    ...(packageJson ? { packageJson } : {}),
  });
  const derived = derive({ graph, entries, boundaries, options: settings.derive });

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
    ...(derived.views.length > 0 ? { views: derived.views } : {}),
    modules: graph.modules.map((module) => ({
      ...module,
      hash: `sha1:${createHash('sha1')
        .update(earlier?.textOf(module.id) ?? readFileSync(resolve(root, module.id)))
        .digest('hex')}`,
    })),
    nodes: derived.nodes,
    edges: derived.edges,
  };
  return { document, entries };
}

/**
 * Runs slow work with someone to tell: which files are left out or may be incomplete, one line
 * each, and a progress bar where a person is watching.
 */
export function withListener<T>(
  io: Pick<Io, 'err' | 'now' | 'terminal'>,
  work: (listener: Listener) => T,
): T {
  const progress = createProgress(io);
  const say = (text: string) => {
    progress.clear();
    io.err(text);
  };
  try {
    return work({
      onSkip: (file, reason) => say(`Skipped ${file}: ${reason}.\n`),
      onWarning: (file, message) => say(`Warning: ${file} ${message}\n`),
      onProgress: progress.report,
    });
  } finally {
    progress.clear();
  }
}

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
  io: Pick<Io, 'env' | 'now' | 'err' | 'terminal'>,
): ScanOutcome {
  return withListener(io, (listener) => {
    const { document } = analyzeFolder(root, timestamp(io), undefined, listener);
    return writeMap(document, out);
  });
}

function writeMap(scanned: CgraphDocument, out: string): ScanOutcome {
  let document = scanned;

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
