import { execFileSync } from 'node:child_process';
import { devNull } from 'node:os';
import type { ChangedSpan } from '@clario/core';
import { parseDiff, splitDiff } from './diff.ts';
import { Failure, UsageError } from './io.ts';

/**
 * Config keys that make git start a program. The project's `.git/config` is as untrusted
 * as its code, so these values are passed in the environment, which wins over every
 * config file.
 */
const NO_EXEC_CONFIG: readonly (readonly [key: string, value: string])[] = [
  ['core.fsmonitor', 'false'],
  ['core.hooksPath', devNull],
  ['core.pager', ''],
  ['core.sshCommand', ''],
  ['core.askPass', ''],
  ['credential.helper', ''],
];

/** The same kind of keys, named after a filter, hook or URL the project picks. */
const NAMED_NO_EXEC_KEYS =
  '^(filter\\..+\\.(clean|smudge|process|required)|hook\\..+\\.(command|event)|credential\\..+\\.helper)$';

/**
 * A partial clone fetches missing objects through the project's remote settings (ssh
 * command, upload-pack, credential helpers), so git never fetches, prompts or writes.
 */
const NO_EXEC_ENV = {
  GIT_NO_LAZY_FETCH: '1',
  GIT_ALLOW_PROTOCOL: '',
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
} as const;

/** Diff drivers, textconv and submodule status checks all run programs from config. */
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--ignore-submodules=all'] as const;

interface Piped {
  input: string;
  encoding: 'latin1';
}
type Git = (args: readonly string[], piped?: Piped) => string;

function spawnGit(
  cwd: string,
  env: NodeJS.ProcessEnv,
  args: readonly string[],
  piped?: Piped,
): string {
  return execFileSync('git', ['--no-pager', ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    stdio: [piped ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    ...piped,
  });
}

/** Appends `pairs` after any `GIT_CONFIG_COUNT` entries the user already set. */
function configEnv(pairs: readonly (readonly [string, string])[]): Record<string, string> {
  const own = Number(process.env.GIT_CONFIG_COUNT);
  const start = Number.isSafeInteger(own) && own > 0 ? own : 0;
  const env: Record<string, string> = { GIT_CONFIG_COUNT: String(start + pairs.length) };
  pairs.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${start + index}`] = key;
    env[`GIT_CONFIG_VALUE_${start + index}`] = value;
  });
  return env;
}

function namedOverrides(names: readonly string[]): [string, string][] {
  const overrides = new Map<string, string>();
  for (const name of names) {
    const section = name.slice(0, name.indexOf('.'));
    const subsection = name.slice(section.length + 1, name.lastIndexOf('.'));
    if (section === 'filter') {
      for (const key of ['clean', 'smudge', 'process'])
        overrides.set(`filter.${subsection}.${key}`, '');
      overrides.set(`filter.${subsection}.required`, 'false');
    } else if (section === 'hook') {
      overrides.set(`hook.${subsection}.enabled`, 'false');
    } else {
      overrides.set(name, '');
    }
  }
  return [...overrides];
}

/** Git in `cwd`, with every config key that could start a program switched off. */
function git(cwd: string): Git {
  const base = { ...process.env, ...NO_EXEC_ENV };
  let names: string[] = [];
  try {
    names = spawnGit(cwd, { ...base, ...configEnv(NO_EXEC_CONFIG) }, [
      'config',
      '--null',
      '--name-only',
      '--get-regexp',
      NAMED_NO_EXEC_KEYS,
    ])
      .split('\0')
      .filter(Boolean);
  } catch (error) {
    // Exit status 1 means no key matched.
    if ((error as { status?: unknown }).status !== 1) throw error;
  }
  const env = { ...base, ...configEnv([...NO_EXEC_CONFIG, ...namedOverrides(names)]) };
  return (args, piped) => spawnGit(cwd, env, args, piped);
}

function reason(error: unknown): string {
  const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
  return stderr.slice(stderr.lastIndexOf('\n') + 1).replace(/^fatal: /, '');
}

export interface GitChanges {
  /** Changed lines as they are now; for lines only taken out, those around the gap. */
  spans: ChangedSpan[];
  /** The same without the gaps, and new files whole. */
  written: ChangedSpan[];
  /** Lines only taken out, by their numbers at the base. Deleted files are not in it. */
  removed: ChangedSpan[];
  files: string[];
  /** Files the diff removed. */
  deleted: string[];
  /** Reads the text of these files at the base at once, since each look on its own starts git. */
  load: (files: readonly string[]) => void;
  /** A file's text at the base; undefined for one that was not there. */
  before: (file: string) => string | undefined;
}

/**
 * What changed since `base` branched off, in the working tree: committed work, edits
 * and new untracked files. Paths are relative to `cwd`. Git only reads; nothing from
 * the project is executed.
 */
export function changesSince(cwd: string, base: string): GitChanges {
  if (base.startsWith('-'))
    throw new UsageError(`The base ref can't start with a dash: "${base}".`);
  let run: Git;
  try {
    run = git(cwd);
    run(['rev-parse', '--is-inside-work-tree']);
  } catch {
    throw new Failure(`${cwd} isn't in a git repository, so there's nothing to compare with.`);
  }

  let from: string;
  try {
    run(['rev-parse', '--verify', '--quiet', `${base}^{commit}`]);
    from = run(['merge-base', base, 'HEAD']).trim();
  } catch {
    throw new Failure(`Git doesn't know "${base}". Try a branch, tag or commit, like origin/main.`);
  }

  const read = (args: readonly string[]) => {
    try {
      return run(args);
    } catch (error) {
      throw new Failure(`Git couldn't compare with "${base}": ${reason(error)}`);
    }
  };
  const diff = read([
    '-c',
    'core.quotepath=false',
    'diff',
    ...DIFF_FLAGS,
    '--relative',
    '--no-renames',
    '--unified=0',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    '--no-color',
    from,
    '--',
  ]);
  const deleted = read([
    'diff',
    ...DIFF_FLAGS,
    '--relative',
    '--no-renames',
    '--name-only',
    '--diff-filter=D',
    '-z',
    from,
    '--',
  ])
    .split('\0')
    .filter(Boolean)
    .sort();
  const untracked = read(['ls-files', '--others', '--exclude-standard', '-z'])
    .split('\0')
    .filter(Boolean);

  const added = untracked.map((file) => ({ file }));
  const spans = [...parseDiff(diff), ...added];
  const { written, removed } = splitDiff(diff);
  const texts = new Map<string, string | undefined>();
  const before = (file: string): string | undefined => {
    if (!texts.has(file)) {
      try {
        texts.set(file, run(['cat-file', 'blob', `${from}:./${file}`]));
      } catch {
        texts.set(file, undefined);
      }
    }
    return texts.get(file);
  };
  const load = (files: readonly string[]): void => {
    const wanted = files.filter((file) => !texts.has(file) && !file.includes('\n'));
    if (wanted.length === 0) return;
    const input = wanted.map((file) => `${from}:./${file}\n`).join('');
    // Sizes are in bytes, and latin1 keeps each byte a character.
    const all = run(['cat-file', '--batch'], { input, encoding: 'latin1' });
    let at = 0;
    for (const file of wanted) {
      const end = all.indexOf('\n', at);
      const size = / blob (\d+)$/.exec(all.slice(at, end))?.[1];
      at = end + 1;
      if (size === undefined) {
        texts.set(file, undefined);
        continue;
      }
      const text = all.slice(at, at + Number(size));
      texts.set(file, Buffer.from(text, 'latin1').toString('utf8'));
      at += Number(size) + 1;
    }
  };
  return {
    spans,
    load,
    written: [...written, ...added],
    removed,
    files: [...new Set(spans.map((span) => span.file))].sort(),
    deleted,
    before,
  };
}
