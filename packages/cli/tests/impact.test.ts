import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDiff } from '../src/diff.ts';
import { clario, copyFixture, git, writeProject } from './helpers.ts';

/** The express-auth fixture as a git repo with one commit on `main`. */
const repo = () => {
  const dir = copyFixture('express-auth');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};

const edit = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to));
};

describe('clario impact', () => {
  it('maps a changed line to the actions and features that run it', async () => {
    const dir = repo();
    edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");

    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`1 file changed, touching 1 function.
Actions: POST /auth/login
Features: Auth
`);
  });

  it('prints JSON with --json', async () => {
    const dir = repo();
    edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");
    const result = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    expect(JSON.parse(result.stdout)).toEqual({
      base: 'HEAD',
      files: ['src/lib/token.js'],
      deleted: [],
      changed: ['src/lib/token.js#signToken'],
      affected: [
        'src/lib/token.js#signToken',
        'src/services/auth.js#AuthService.login',
        "src/routes/auth.js#router.post('/auth/login')$0",
      ].sort(),
      actions: ['act:POST /auth/login'],
      features: ['feat:auth'],
      unmapped: [],
    });
  });

  it('compares with where the branch left its base, including committed work', async () => {
    const dir = repo();
    git(dir, 'switch', '-q', '-c', 'feature');
    edit(
      dir,
      'src/services/auth.js',
      'this.#sessions.delete(userId);',
      'this.#sessions.delete(userId); // gone',
    );
    git(dir, 'commit', '-q', '-am', 'tweak logout');
    git(dir, 'switch', '-q', 'main');
    edit(dir, 'src/repo/users.js', 'return users.get(email) ?? null;', 'return null;');
    git(dir, 'commit', '-q', '-am', 'main moves on');
    git(dir, 'switch', '-q', 'feature');

    const result = await clario(['impact', '--base', 'main', '--json'], { cwd: dir });
    const parsed = JSON.parse(result.stdout);
    expect(parsed.files).toEqual(['src/services/auth.js']);
    expect(parsed.actions).toEqual(['act:POST /auth/logout']);
  });

  it('follows a change inside a callback to the action that hands it over', async () => {
    const dir = writeProject({
      'package.json': '{"name":"cb"}',
      'src/ids.js': 'export function idOf(user) {\n  return user.id;\n}\n',
      'src/list.js':
        "import { idOf } from './ids.js';\nexport function list(users) {\n  return users.map((user) => idOf(user));\n}\n",
    });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'init');
    edit(dir, 'src/ids.js', 'user.id', 'user.uid');
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.stdout).toBe(`1 file changed, touching 1 function.
Actions: list
Features: List
No call to list was found, so it counts as an action itself. Clario can miss a call, so check who uses it.
`);
  });

  it('says which changed functions no known path runs, instead of a bare none', async () => {
    const dir = repo();
    writeFileSync(
      join(dir, 'src/lib/unused.js'),
      'function one() { return 1; }\nfunction two() { return 2; }\n',
    );
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.stdout).toBe(`1 file changed, touching 2 functions.
Actions: none found
Features: none found
No known path runs one (src/lib/unused.js), two (src/lib/unused.js). Clario can miss a call, so check who uses them.
`);
  });

  it('names top-level code only when the change reaches no action', async () => {
    const dir = repo();
    edit(
      dir,
      'src/routes/auth.js',
      'const auth = new AuthService();',
      'const auth = new AuthService(1);',
    );
    const alone = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    expect(JSON.parse(alone.stdout).unmapped).toEqual(['src/routes/auth.js#<module>']);
    const text = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(text.stdout).not.toContain('No known path runs');
  });

  it('counts a deleted line as touching the function around it', async () => {
    const dir = repo();
    edit(dir, 'src/services/auth.js', '    this.#sessions.set(user.id, token);\n', '');
    const result = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    expect(JSON.parse(result.stdout).changed).toEqual(['src/services/auth.js#AuthService.login']);
  });

  it('lists deleted files on stderr instead of dropping them silently', async () => {
    const dir = repo();
    rmSync(join(dir, 'src/lib/logger.js'));
    edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");

    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(
      "Couldn't map 1 deleted file: src/lib/logger.js. Code that used it shows up only where it changed too.\n",
    );
    expect(result.stdout).toContain('Actions: POST /auth/login');

    const json = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    expect(JSON.parse(json.stdout).deleted).toEqual(['src/lib/logger.js']);
  });

  it('says files, plural, for several deleted files', async () => {
    const dir = repo();
    rmSync(join(dir, 'src/lib/logger.js'));
    rmSync(join(dir, 'src/repo/users.js'));
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.stderr).toContain(
      "Couldn't map 2 deleted files: src/lib/logger.js, src/repo/users.js.",
    );
  });

  describe('--markdown', () => {
    it('writes a pull request comment grouped by feature', async () => {
      const dir = repo();
      edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");
      const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(`<!-- clario-impact -->
## Clario impact

1 file changed, touching 1 function.

**\`Auth\`**
- \`POST /auth/login\`
`);
    });

    it('lists every touched action under its own feature', async () => {
      const dir = repo();
      edit(
        dir,
        'src/services/auth.js',
        'this.#sessions.delete(userId);',
        'this.#sessions.clear();',
      );
      edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");
      const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
      expect(result.stdout).toBe(`<!-- clario-impact -->
## Clario impact

2 files changed, touching 2 functions.

**\`Auth\`**
- \`POST /auth/login\`
- \`POST /auth/logout\`
`);
    });

    it('names deleted files it could not map', async () => {
      const dir = repo();
      rmSync(join(dir, 'src/lib/logger.js'));
      rmSync(join(dir, 'src/repo/users.js'));
      edit(dir, 'src/lib/token.js', "expiresIn: '1h'", "expiresIn: '2h'");
      const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
      expect(result.stdout).toContain(
        "\nCouldn't map 2 deleted files: `src/lib/logger.js`, `src/repo/users.js`. Code that used them shows up only where it changed too.\n",
      );
      expect(result.stdout).toContain('- `POST /auth/login`');
    });

    it('says plainly when nothing changed, and keeps the marker', async () => {
      const dir = repo();
      writeFileSync(join(dir, 'NOTES.md'), 'hello\n');
      const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(`<!-- clario-impact -->
## Clario impact

No functions changed, so no actions are affected.
`);
    });

    it('says so when changed code is not run by any action', async () => {
      const dir = repo();
      writeFileSync(join(dir, 'src/lib/unused.js'), 'function unused() { return 1; }\n');
      const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
      expect(result.stdout).toBe(`<!-- clario-impact -->
## Clario impact

1 file changed, touching 1 function.

No known action runs the changed code.

No known path runs \`unused\` (\`src/lib/unused.js\`). Clario can miss a call, so check who uses it.
`);
    });

    it('is a usage error together with --json', async () => {
      const dir = repo();
      const result = await clario(['impact', '--base', 'HEAD', '--markdown', '--json'], {
        cwd: dir,
      });
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('--markdown and --json');
      expect(result.stdout).toBe('');
    });
  });

  it('counts a new untracked file', async () => {
    const dir = repo();
    writeFileSync(join(dir, 'src/lib/extra.js'), 'export function extra() { return 1; }\n');
    const result = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    const parsed = JSON.parse(result.stdout);
    expect(parsed.changed).toEqual(['src/lib/extra.js#extra']);
    expect(parsed.actions).toEqual(['act:extra']);
  });

  it('says so when nothing that maps to code changed', async () => {
    const dir = repo();
    writeFileSync(join(dir, 'NOTES.md'), 'hello\n');
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('No functions changed, so no actions are affected.\n');
  });

  it('explains an unknown ref', async () => {
    const dir = repo();
    const result = await clario(['impact', '--base', 'nope'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`Git doesn't know "nope"`);
  });

  it('explains a folder that is not a git repository', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("isn't in a git repository");
  });

  it('needs --base, and refuses a ref that looks like an option', async () => {
    const dir = repo();
    expect((await clario(['impact'], { cwd: dir })).code).toBe(2);
    const sneaky = await clario(['impact', '--base', '--output=pwned'], { cwd: dir });
    expect(sneaky.code).toBe(2);
    expect(sneaky.stderr).toContain("can't start with a dash");
  });

  it('works from a subfolder of the repository', async () => {
    const dir = writeProject({
      'pkg/package.json': '{"name":"inner","bin":"bin.js"}',
      'pkg/bin.js': 'export function main() {\n  return 1;\n}\n',
    });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'init');
    edit(dir, 'pkg/bin.js', 'return 1;', 'return 2;');
    const result = await clario(['impact', 'pkg', '--base', 'HEAD', '--json'], { cwd: dir });
    expect(JSON.parse(result.stdout).changed).toEqual(['bin.js#main']);
  });
});

describe('parseDiff', () => {
  const diff = (body: string) => `diff --git a/x b/x\n--- a/x\n${body}`;

  it('turns hunks into changed line ranges in the new file', () => {
    const text = diff('+++ b/src/a.js\n@@ -3,2 +3,4 @@ fn\n+x\n@@ -10 +12 @@\n-y\n+z\n');
    expect(parseDiff(text)).toEqual([
      { file: 'src/a.js', lines: [3, 6] },
      { file: 'src/a.js', lines: [12, 12] },
    ]);
  });

  it('widens a pure deletion to the lines on both sides of it', () => {
    expect(parseDiff(diff('+++ b/a.js\n@@ -5,2 +4,0 @@\n-x\n-y\n'))).toEqual([
      { file: 'a.js', lines: [4, 5] },
    ]);
    expect(parseDiff(diff('+++ b/a.js\n@@ -1,2 +0,0 @@\n-x\n-y\n'))).toEqual([
      { file: 'a.js', lines: [1, 1] },
    ]);
  });

  it('skips deleted files and handles names with spaces and quotes', () => {
    const text = [
      '--- a/gone.js',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      '--- a/my file.js',
      '+++ b/my file.js\t',
      '@@ -1 +1 @@',
      '--- a/q.js',
      '+++ "b/we\\"ird.js"',
      '@@ -2 +2 @@',
    ].join('\n');
    expect(parseDiff(text)).toEqual([
      { file: 'my file.js', lines: [1, 1] },
      { file: 'we"ird.js', lines: [2, 2] },
    ]);
  });
});
