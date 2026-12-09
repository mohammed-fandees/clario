import { realpath, stat } from 'node:fs/promises';
import path, { join, type PlatformPath } from 'node:path';

/** The path points outside the folder it must stay in, or is not a usable path at all. */
export class PathRejected extends Error {
  override readonly name = 'PathRejected';
}

/** The path is safe but there is no file there. */
export class PathMissing extends Error {
  override readonly name = 'PathMissing';
}

const DRIVE = /^[a-zA-Z]:/;
const ENCODED = /%[0-9a-fA-F]{2}/;

function lexicallySafe(requested: string): string[] {
  if (requested === '' || requested.includes('\0'))
    throw new PathRejected('Empty or invalid path.');
  // Percent escapes never belong in a decoded path; one still here means double encoding.
  if (ENCODED.test(requested)) throw new PathRejected('Encoded path.');
  if (requested.startsWith('/') || requested.startsWith('\\') || DRIVE.test(requested)) {
    throw new PathRejected('Absolute path.');
  }
  const parts = requested.split(/[\\/]+/).filter((part) => part !== '' && part !== '.');
  if (parts.length === 0) throw new PathRejected('No file named.');
  if (parts.includes('..')) throw new PathRejected('Path climbs out of its folder.');
  return parts;
}

const same = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** Whether `target` is below `root`. On Windows a file on another drive is outside, however it is named. */
export function isInside(root: string, target: string, api: PlatformPath = path): boolean {
  const rel = api.relative(root, target);
  if (rel === '' || api.isAbsolute(rel)) return false;
  const first = rel.split(api.sep)[0] ?? '';
  return !same(first, '..');
}

/**
 * The real path of a file named relative to `root`, or a refusal. Links are followed before the
 * check, so one that leads out of `root` is refused even though its name looks inside.
 */
export async function resolveInside(root: string, requested: string): Promise<string> {
  const parts = lexicallySafe(requested);
  let realRoot: string;
  let real: string;
  try {
    realRoot = await realpath(root);
  } catch {
    throw new PathMissing('The folder is gone.');
  }
  try {
    real = await realpath(join(realRoot, ...parts));
  } catch {
    throw new PathMissing('No such file.');
  }
  if (!isInside(realRoot, real)) throw new PathRejected('Path leads outside the folder.');
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    info = await stat(real);
  } catch {
    throw new PathMissing('No such file.');
  }
  if (!info.isFile()) throw new PathMissing('Not a file.');
  return real;
}
