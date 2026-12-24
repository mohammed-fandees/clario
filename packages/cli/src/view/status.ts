import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { MapStatus } from '@clario/host-bridge';
import { loadConfig } from '../config.ts';
import { discoverSources } from '../discover.ts';
import { PathMissing, resolveInside } from './paths.ts';

interface Hashed {
  /** Size and modification time the hash was taken at. */
  stamp: string;
  hash: string;
}

/** Files looked at side by side. */
const AT_ONCE = 64;

const stampOf = ({ mtimeMs, size }: { mtimeMs: number; size: number }) => `${mtimeMs}-${size}`;

/** The files a scan would read now. An unreadable config is the scan's to report, not ours. */
function sourcesNow(root: string): string[] {
  try {
    return discoverSources(root, loadConfig(root));
  } catch {
    return [];
  }
}

/**
 * Compares the map with the files it was made from, by the content hashes it holds. The returned
 * function is called every few seconds, so a file is only read again once its size or time changes.
 * It answers undefined when there is no readable map, which is also how one looks mid-write.
 */
export function createMapStatus(
  root: string,
  graphFile: string,
): () => Promise<MapStatus | undefined> {
  const hashes = new Map<string, Hashed>();
  /** Parsing a big map takes longer than everything else here, so it is done once per version. */
  let read: { version: string; modules: { id: string; hash: string }[] } | undefined;

  const hashOf = async (file: string): Promise<string> => {
    const real = await resolveInside(root, file);
    const stamp = stampOf(await stat(real));
    const known = hashes.get(file);
    if (known?.stamp === stamp) return known.hash;
    const hash = `sha1:${createHash('sha1')
      .update(await readFile(real))
      .digest('hex')}`;
    hashes.set(file, { stamp, hash });
    return hash;
  };

  return async () => {
    let version: string;
    try {
      version = stampOf(await stat(graphFile));
      if (read?.version !== version) {
        const doc = JSON.parse(await readFile(graphFile, 'utf8')) as { modules?: unknown };
        if (!Array.isArray(doc.modules)) return undefined;
        const modules = doc.modules.filter(
          (item) => typeof item?.id === 'string' && typeof item?.hash === 'string',
        );
        read = { version, modules };
      }
    } catch {
      return undefined;
    }
    const { modules } = read;

    const changed: string[] = [];
    const removed: string[] = [];
    let found = 0;
    const compare = async ({ id, hash }: { id: string; hash: string }) => {
      try {
        const current = await hashOf(id);
        found++;
        if (current !== hash) changed.push(id);
      } catch (error) {
        if (error instanceof PathMissing) removed.push(id);
      }
    };
    for (let i = 0; i < modules.length; i += AT_ONCE) {
      await Promise.all(modules.slice(i, i + AT_ONCE).map(compare));
    }
    // None of its files here: the map was written away from its project, so there is nothing to compare.
    if (found === 0) return { version, changed: [], added: [], removed: [] };

    const mapped = new Set(modules.map((module) => module.id));
    const added = sourcesNow(root).filter((file) => !mapped.has(file));
    return { version, changed: changed.sort(), added, removed: removed.sort() };
  };
}
