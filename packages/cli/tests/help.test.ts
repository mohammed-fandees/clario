import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import type { Io } from '../src/io.ts';
import { run } from '../src/run.ts';
import { clario, git, writeProject } from './helpers.ts';

const COMMANDS = ['scan', 'validate', 'query', 'context', 'impact', 'view'];

const capture = async (args: string[], update?: Io['update']) => {
  let stdout = '';
  let stderr = '';
  const code = await run(args, {
    cwd: process.cwd(),
    env: {},
    now: () => new Date(0),
    out: (text) => {
      stdout += text;
    },
    err: (text) => {
      stderr += text;
    },
    ...(update ? { update } : {}),
  });
  return { code, stdout, stderr };
};

describe('clario --help', () => {
  it('is the same for -h, --help and `help`, and teaches the first steps', async () => {
    const long = await capture(['--help']);
    expect((await capture(['-h'])).stdout).toBe(long.stdout);
    expect((await capture(['help'])).stdout).toBe(long.stdout);
    expect(long.code).toBe(0);
    for (const text of [
      'clario scan',
      'clario view',
      'EXAMPLES',
      '-h, --help',
      '-v, --version',
      '--update',
      'https://clario.fandees.tech/docs/',
      'Exit codes',
    ]) {
      expect(long.stdout).toContain(text);
    }
  });

  it.each(COMMANDS)(
    '%s has details, examples and the same text from every way to ask',
    async (name) => {
      const direct = await capture([name, '--help']);
      expect(direct.code).toBe(0);
      expect(direct.stdout).toContain('EXAMPLES');
      expect(direct.stdout).toContain(`clario ${name}`);
      expect((await capture([name, '-h'])).stdout).toBe(direct.stdout);
      expect((await capture(['help', name])).stdout).toBe(direct.stdout);
    },
  );

  it('refuses `help` for a command that does not exist', async () => {
    const result = await capture(['help', 'nope']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('nope');
  });
});

describe('clario -v', () => {
  it.each(['-v', '--version'])('%s prints the version', async (flag) => {
    const result = await capture([flag]);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toBe(pkg.version);
  });
});

describe('clario --update', () => {
  it('runs the updater and returns its exit code', async () => {
    let called = 0;
    const ok = await capture(['--update'], async () => {
      called += 1;
      return 0;
    });
    expect(ok.code).toBe(0);
    expect(called).toBe(1);
    expect(ok.stdout).toContain(pkg.version);
    expect(ok.stdout).toContain('npm install -g clario@latest');

    const failed = await capture(['--update'], async () => 1);
    expect(failed.code).toBe(1);
    expect(failed.stderr).toContain('npm install -g clario@latest');
  });

  it('does not mix with other arguments', async () => {
    let called = 0;
    const result = await capture(['--update', 'scan'], async () => {
      called += 1;
      return 0;
    });
    expect(result.code).toBe(2);
    expect(called).toBe(0);
  });

  it('says so when this run cannot update', async () => {
    const result = await capture(['--update']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('npm install -g clario@latest');
  });
});

describe('short options', () => {
  it('-b and -j work for impact, -p is accepted by view', async () => {
    const dir = writeProject({
      'package.json': '{"name":"p"}',
      'src/a.js': 'export function a() {}\n',
    });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'init');
    const result = await clario(['impact', '-b', 'HEAD', '-j'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).base).toBe('HEAD');

    const help = await capture(['view', '--help']);
    expect(help.stdout).toMatch(/-p, --port/);
    expect(help.stdout).toMatch(/-o, --open/);
  });
});
