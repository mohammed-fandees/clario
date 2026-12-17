import { type ChildProcess, spawn } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clario, git, type Result, writeProject } from './helpers.ts';

const PROJECT = {
  'package.json': '{"name":"app","bin":"bin.js"}',
  'bin.js': 'export function main() {\n  return 1;\n}\n',
  'README.md': 'app\n',
};

// Git runs these through its own sh, which reads forward slashes on every platform.
const forShell = (path: string) => path.replaceAll('\\', '/');

/** A script that leaves a marker file behind if anything runs it. */
function trap() {
  const dir = writeProject({});
  const marker = join(dir, 'ran');
  const script = join(dir, 'trap.sh');
  writeFileSync(script, `#!/bin/sh\necho ran >> '${forShell(marker)}'\nexit 1\n`);
  chmodSync(script, 0o755);
  return { marker, script: forShell(script) };
}

const edit = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to));
};

const hook = (folder: string, script: string) => {
  const path = join(folder, 'post-index-change');
  copyFileSync(script, path);
  chmodSync(path, 0o755);
};

/** A repository with one commit and one edited function. */
function edited() {
  const dir = writeProject(PROJECT);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  edit(dir, 'bin.js', 'return 1;', 'return 2;');
  // Same content, newer mtime: `git diff` refreshes the index for it, which fires index hooks.
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(dir, 'README.md'), later, later);
  return dir;
}

/** A blob-less clone: the previous version of bin.js was never downloaded, so diffing needs a fetch. */
function partialClone() {
  const origin = writeProject(PROJECT);
  git(origin, 'init', '-q', '-b', 'main');
  git(origin, 'add', '.');
  git(origin, 'commit', '-q', '-m', 'one');
  edit(origin, 'bin.js', 'return 1;', 'return 2;');
  git(origin, 'commit', '-q', '-am', 'two');
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  const parent = writeProject({});
  git(parent, 'clone', '-q', '--filter=blob:none', pathToFileURL(origin).href, 'clone');
  return { dir: join(parent, 'clone'), origin };
}

/** Runs impact, turning an unexpected throw into a result so the marker is always checked first. */
const impact = (dir: string, base: string): Promise<Result> =>
  clario(['impact', '--base', base, '--json'], { cwd: dir }).catch((error: unknown) => ({
    code: -1,
    stdout: '',
    stderr: String(error),
  }));

const attributes = (dir: string, line: string) => writeFileSync(join(dir, '.gitattributes'), line);

describe('clario impact never runs a command from the project git config', () => {
  const local: [string, (dir: string, script: string) => void][] = [
    ['core.fsmonitor', (dir, script) => git(dir, 'config', 'core.fsmonitor', script)],
    [
      'core.hooksPath',
      (dir, script) => {
        const hooks = writeProject({});
        hook(hooks, script);
        git(dir, 'config', 'core.hooksPath', forShell(hooks));
      },
    ],
    ['a hook in .git/hooks', (dir, script) => hook(join(dir, '.git', 'hooks'), script)],
    [
      'hook.<name>.command',
      (dir, script) => {
        git(dir, 'config', 'hook.trap.command', script);
        git(dir, 'config', 'hook.trap.event', 'post-index-change');
      },
    ],
    [
      'core.pager and pager.<command>',
      (dir, script) => {
        git(dir, 'config', 'core.pager', script);
        git(dir, 'config', 'pager.diff', script);
      },
    ],
    ['diff.external', (dir, script) => git(dir, 'config', 'diff.external', script)],
    [
      'diff.<driver>.command',
      (dir, script) => {
        attributes(dir, '*.js diff=trap\n');
        git(dir, 'config', 'diff.trap.command', script);
      },
    ],
    [
      'diff.<driver>.textconv',
      (dir, script) => {
        attributes(dir, '*.js diff=trap\n');
        git(dir, 'config', 'diff.trap.textconv', script);
      },
    ],
    [
      'filter.<driver>.clean',
      (dir, script) => {
        attributes(dir, '*.js filter=trap\n');
        git(dir, 'config', 'filter.trap.clean', script);
      },
    ],
    [
      'filter.<driver>.clean with required = true',
      (dir, script) => {
        attributes(dir, '*.js filter=trap\n');
        git(dir, 'config', 'filter.trap.clean', script);
        git(dir, 'config', 'filter.trap.required', 'true');
      },
    ],
    [
      'filter.<driver>.smudge',
      (dir, script) => {
        attributes(dir, '*.js filter=trap\n');
        git(dir, 'config', 'filter.trap.smudge', script);
      },
    ],
    [
      'filter.<driver>.process',
      (dir, script) => {
        attributes(dir, '*.js filter=trap\n');
        git(dir, 'config', 'filter.trap.process', script);
      },
    ],
  ];

  it.each(local)('ignores %s and still reports the change', async (_key, arm) => {
    const dir = edited();
    const { marker, script } = trap();
    arm(dir, script);

    const result = await impact(dir, 'HEAD');
    expect(existsSync(marker)).toBe(false);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).changed).toEqual(['bin.js#main']);
  });

  it('ignores filter.<driver>.clean in the config of a dirty submodule', async () => {
    const lib = writeProject({ 'lib.js': 'export const x = 1;\n' });
    git(lib, 'init', '-q', '-b', 'main');
    git(lib, 'add', '.');
    git(lib, 'commit', '-q', '-m', 'init');
    const dir = edited();
    git(dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', forShell(lib), 'lib');
    git(dir, 'commit', '-q', '-m', 'add lib');
    const { marker, script } = trap();
    const sub = join(dir, 'lib');
    attributes(sub, '*.js filter=trap\n');
    git(sub, 'config', 'filter.trap.clean', script);
    edit(sub, 'lib.js', 'x = 1', 'x = 2');

    const result = await impact(dir, 'HEAD');
    expect(existsSync(marker)).toBe(false);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout).changed).toEqual(['bin.js#main']);
  });

  describe('when git would have to fetch', () => {
    // A server that asks for a password, so git reaches for credential helpers and askpass.
    // It runs in its own process because impact blocks this one while git waits on it.
    const SERVER = `
      const log = process.argv[1];
      require('node:http')
        .createServer((req, res) => {
          require('node:fs').appendFileSync(log, 'x');
          res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="x"' }).end();
        })
        .listen(0, '127.0.0.1', function () { console.log(this.address().port); });
    `;
    const logDir = mkdtempSync(join(tmpdir(), 'clario-requests-'));
    const log = join(logDir, 'requests');
    writeFileSync(log, '');
    const requests = () => readFileSync(log, 'utf8').length;
    let server: ChildProcess | undefined;
    let port = 0;
    const saved = { askpass: process.env.GIT_ASKPASS, prompt: process.env.GIT_TERMINAL_PROMPT };

    beforeAll(async () => {
      // The user's own askpass would win over core.askPass, and a terminal prompt would hang.
      delete process.env.GIT_ASKPASS;
      process.env.GIT_TERMINAL_PROMPT = '0';
      const child = spawn(process.execPath, ['-e', SERVER, log], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      server = child;
      port = await new Promise<number>((done, fail) => {
        child.once('error', fail);
        child.stdout?.once('data', (chunk: Buffer) => done(Number(String(chunk).trim())));
      });
    });

    afterAll(() => {
      if (saved.askpass === undefined) delete process.env.GIT_ASKPASS;
      else process.env.GIT_ASKPASS = saved.askpass;
      if (saved.prompt === undefined) delete process.env.GIT_TERMINAL_PROMPT;
      else process.env.GIT_TERMINAL_PROMPT = saved.prompt;
      server?.kill();
      rmSync(logDir, { recursive: true, force: true });
    });

    const http = (dir: string) => {
      git(dir, 'remote', 'set-url', 'origin', `http://127.0.0.1:${port}/app.git`);
      git(dir, 'config', 'credential.helper', '');
    };

    const remote: [string, (dir: string, script: string, origin: string) => void][] = [
      [
        'core.sshCommand',
        (dir, script) => {
          git(dir, 'remote', 'set-url', 'origin', 'ssh://git@example.invalid/app.git');
          git(dir, 'config', 'core.sshCommand', script);
        },
      ],
      [
        'core.gitProxy',
        (dir, script) => {
          git(dir, 'remote', 'set-url', 'origin', 'git://example.invalid/app.git');
          git(dir, 'config', 'core.gitProxy', script);
        },
      ],
      [
        'remote.<name>.uploadpack',
        (dir, script, origin) => {
          git(dir, 'remote', 'set-url', 'origin', forShell(origin));
          git(dir, 'config', 'remote.origin.uploadpack', script);
        },
      ],
      [
        'protocol.<name>.allow with an ext:: remote',
        (dir, script) => {
          git(dir, 'config', 'protocol.ext.allow', 'always');
          git(dir, 'remote', 'set-url', 'origin', `ext::${script}`);
        },
      ],
      [
        'credential.helper',
        (dir, script) => {
          http(dir);
          git(dir, 'config', '--add', 'credential.helper', script);
        },
      ],
      [
        'credential.<url>.helper',
        (dir, script) => {
          http(dir);
          git(dir, 'config', `credential.http://127.0.0.1:${port}.helper`, script);
        },
      ],
      [
        'core.askPass',
        (dir, script) => {
          http(dir);
          git(dir, 'config', 'core.askPass', script);
        },
      ],
    ];

    it.each(remote)('ignores %s and fetches nothing', async (_key, arm) => {
      const { dir, origin } = partialClone();
      const { marker, script } = trap();
      arm(dir, script, origin);
      const before = requests();

      const result = await impact(dir, 'HEAD~1');
      expect(existsSync(marker)).toBe(false);
      expect(requests()).toBe(before);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain(`Git couldn't compare with "HEAD~1"`);
    });

    it('says why a partial clone cannot be compared, instead of fetching from its remote', async () => {
      const { dir } = partialClone();
      const result = await impact(dir, 'HEAD~1');
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`Git couldn't compare with "HEAD~1"`);
    });
  });

  it('keeps git config the user passes through the environment', async () => {
    const dir = edited();
    writeFileSync(join(dir, 'extra.js'), 'export function extra() {\n  return 1;\n}\n');
    const ignore = join(writeProject({ ignore: 'extra.js\n' }), 'ignore');
    const saved = { ...process.env };
    Object.assign(process.env, {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.excludesFile',
      GIT_CONFIG_VALUE_0: forShell(ignore),
    });
    try {
      const result = await impact(dir, 'HEAD');
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout).files).toEqual(['bin.js']);
    } finally {
      for (const key of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });
});
