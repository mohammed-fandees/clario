import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CgraphDocument } from '@clario/schema';
import { afterEach } from 'vitest';
import type { Io } from '../src/io.ts';
import { run } from '../src/run.ts';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

export const FIXED_NOW = new Date('2026-12-08T10:00:00Z');

export const aborted = (signal: AbortSignal) =>
  new Promise<void>((done) => {
    if (signal.aborted) done();
    else signal.addEventListener('abort', () => done(), { once: true });
  });

export async function clario(
  args: string[],
  options: {
    cwd: string;
    env?: Record<string, string>;
    now?: Date;
    /** Instead of `now`, for a clock that moves. */
    clock?: () => Date;
    signal?: AbortSignal;
    terminal?: Io['terminal'];
  },
): Promise<Result> {
  const { signal } = options;
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: options.cwd,
    untilStopped: signal && (() => aborted(signal)),
    env: options.env ?? {},
    now: options.clock ?? (() => options.now ?? FIXED_NOW),
    terminal: options.terminal,
    out: (text) => {
      stdout += text;
    },
    err: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr };
}

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'clario-test-'));
  made.push(dir);
  return dir;
};

/**
 * A private copy of a fixture project, so a scan never writes into the repository.
 * With `folder`, the copy goes one level down, leaving room for sibling folders next to it.
 */
export function copyFixture(name: string, folder?: string): string {
  const dir = folder ? join(tempDir(), folder) : tempDir();
  cpSync(join(fixtures, name), dir, { recursive: true });
  return dir;
}

export function writeProject(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

export const git = (cwd: string, ...args: string[]): string =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    { cwd, encoding: 'utf8' },
  );

/**
 * A copy of a hand-written map whose edge ids are the real ones (`e:` and the start of the sha1 of
 * `from|to|kind|at`), with the steps that name an edge following it. Written maps are checked.
 */
export function withEdgeIds<T extends CgraphDocument>(doc: T): T {
  const renamed = new Map<string, string>();
  const edges = doc.edges.map((edge) => {
    const key = `${edge.from}|${edge.to}|${edge.kind}|${edge.at ? `${edge.at[0]}:${edge.at[1]}` : ''}`;
    const id = `e:${createHash('sha1').update(key).digest('hex').slice(0, 8)}`;
    renamed.set(edge.id, id);
    return { ...edge, id };
  });
  const actions = doc.actions.map((action) => ({
    ...action,
    steps: action.steps.map((step) => ({ ...step, edge: renamed.get(step.edge) ?? step.edge })),
  }));
  return { ...doc, edges, actions };
}
