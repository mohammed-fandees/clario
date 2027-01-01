import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, copyFixture, writeProject } from './helpers.ts';

const LOGIN_METHOD = 'src/services/auth.js#AuthService.login';

const scanned = async () => {
  const dir = copyFixture('express-auth');
  await clario(['scan'], { cwd: dir });
  return dir;
};

describe('clario query', () => {
  it('lists who calls a function, as JSON', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', LOGIN_METHOD, '--json'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      node: { id: LOGIN_METHOD, file: 'src/services/auth.js', line: 9 },
      callers: [
        {
          id: "src/routes/auth.js#router.post('/auth/login')$0",
          kind: 'call',
          at: [9, 22],
          confidence: 'likely',
          await: true,
        },
      ],
    });
  });

  it('lists what a function calls, in call order', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callees', LOGIN_METHOD, '--json'], { cwd: dir });
    const parsed = JSON.parse(result.stdout);
    expect(parsed.callees.map((c: { id: string }) => c.id)).toEqual([
      'src/repo/users.js#findByEmail',
      'pkg:bcrypt#compare',
      'src/lib/logger.js#log',
      'src/lib/token.js#signToken',
    ]);
    expect(parsed.callees[1]).toMatchObject({ kind: 'call', await: true });
  });

  it('finds a function by its plain name when that is unambiguous', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'signToken', '--json'], { cwd: dir });
    expect(JSON.parse(result.stdout).node.id).toBe('src/lib/token.js#signToken');
  });

  it('prints readable lines without --json', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'signToken'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Callers of signToken (src/lib/token.js:5)');
    expect(result.stdout).toContain('AuthService.login');
    expect(result.stdout).toContain('src/services/auth.js:15');
  });

  it('says when nothing calls it', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'src/routes/auth.js#<module>'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('No calls to ');
  });

  it('reads another file with --file', async () => {
    const dir = await scanned();
    await clario(['scan', '--out', 'other.cgraph'], { cwd: dir });
    const result = await clario(
      ['query', 'callers', 'signToken', '--file', 'other.cgraph', '--json'],
      { cwd: dir },
    );
    expect(result.code).toBe(0);
  });

  it('lists the candidates when a name matches more than one function', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'router.post', '--json'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('"router.post" matches 3 functions');
    expect(result.stderr).toContain("src/routes/auth.js#router.post('/auth/login')$0");
    expect(result.stderr).toContain('pkg:express#Router.post');
  });

  it('suggests close matches when nothing fits', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'ignToken', '--json'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('No function matches "ignToken"');
    expect(result.stderr).toContain('Did you mean');
    expect(result.stderr).toContain('src/lib/token.js#signToken');
  });

  it('does not suggest anything when nothing is close', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'callers', 'zzz'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).not.toContain('Did you mean');
  });

  it('treats an unknown kind as a usage mistake', async () => {
    const dir = await scanned();
    const result = await clario(['query', 'sideways', 'signToken'], { cwd: dir });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('callers or callees');
  });

  it('points at scan when there is no map yet', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['query', 'callers', 'signToken'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('clario scan');
  });
});

describe('clario query across workspace packages', () => {
  const ADD = 'packages/math/src/add.js#add';
  const TOTAL = 'packages/app/src/main.js#total';

  const workspace = async () => {
    const dir = copyFixture('link-workspace');
    await clario(['scan'], { cwd: dir });
    return dir;
  };

  const ids = async (dir: string, kind: 'callers' | 'callees', query: string) => {
    const result = await clario(['query', kind, query, '--json'], { cwd: dir });
    expect(result.stderr).toBe('');
    return JSON.parse(result.stdout)[kind].map((item: { id: string }) => item.id);
  };

  it('lists a caller that imports the function through its package', async () => {
    const dir = await workspace();
    expect(await ids(dir, 'callers', ADD)).toEqual([TOTAL]);
  });

  it('treats a function and its package alias as one when asked by name', async () => {
    const dir = await workspace();
    const result = await clario(['query', 'callers', 'add'], { cwd: dir });
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(
      'Callers of add (packages/math/src/add.js:1)\n  total  packages/app/src/main.js:4  call\n',
    );
  });

  it('names the real function among the callees', async () => {
    const dir = await workspace();
    expect(await ids(dir, 'callees', TOTAL)).toEqual(['packages/math/src/scale.js#scale', ADD]);
  });

  it('still answers for the package id itself', async () => {
    const dir = await workspace();
    expect(await ids(dir, 'callers', 'pkg:@acme/math#add')).toEqual([TOTAL]);
  });

  it('gives the alias to the export the package re-exports, not to a namesake', async () => {
    const dir = await workspace();
    expect(await ids(dir, 'callers', 'packages/math/src/scale.js#scale')).toEqual([TOTAL]);
    expect(await ids(dir, 'callers', 'packages/math/src/legacy.js#scale')).toEqual([]);
  });

  it('says what it found when a function calls nothing', async () => {
    const dir = await workspace();
    const result = await clario(['query', 'callees', 'packages/math/src/add.js#unused'], {
      cwd: dir,
    });
    expect(result.stdout).toBe('No calls were found in unused.\n');
  });

  it('says so when nothing calls a function', async () => {
    const dir = await workspace();
    const result = await clario(['query', 'callers', 'packages/math/src/add.js#unused'], {
      cwd: dir,
    });
    expect(result.stdout).toBe(
      'No calls to unused were found. Clario can miss a call, so search the code before you treat it as unused.\n',
    );
  });

  it('finds the packages next to the map, wherever it is run from', async () => {
    const dir = await workspace();
    const result = await clario(['query', 'callers', ADD, '--file', '../../project.cgraph'], {
      cwd: join(dir, 'packages/app'),
    });
    expect(result.stdout).toContain('total  packages/app/src/main.js:4');
  });
});

describe('clario query with the map kept outside the project', () => {
  const DERIVE = 'packages/engine/src/derive.js#derive';

  const mapped = async () => {
    const dir = copyFixture('query-workspace');
    const maps = writeProject({ 'keep.txt': '' });
    const file = join(maps, 'project.cgraph');
    await clario(['scan', '--out', file], { cwd: dir });
    return { dir, file };
  };

  const query = async (query: string) => {
    const { dir, file } = await mapped();
    return clario(['query', 'callers', query, '--file', file], { cwd: dir });
  };

  it('lists the importing caller for the file-path id of an export', async () => {
    const result = await query(DERIVE);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(
      'Callers of derive (packages/engine/src/derive.js:1)\n  build  packages/app/src/main.js:4  call\n',
    );
  });

  it('resolves a bare name to the one function behind its package alias', async () => {
    const result = await query('derive');
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(
      'Callers of derive (packages/engine/src/derive.js:1)\n  build  packages/app/src/main.js:4  call\n',
    );
  });

  it('still lists both functions when a bare name matches two different ones', async () => {
    const result = await query('render');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('"render" matches 2 functions');
    expect(result.stderr).toContain('packages/engine/src/render.js#render');
    expect(result.stderr).toContain('packages/tools/src/render.js#render');
    expect(result.stderr).not.toContain('pkg:');
  });
});
