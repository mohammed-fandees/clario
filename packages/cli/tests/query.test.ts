import { describe, expect, it } from 'vitest';
import { clario, copyFixture } from './helpers.ts';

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
    expect(result.stdout).toContain('Nothing calls');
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
    expect(result.stderr).toContain('"router.post" matches 2 functions');
    expect(result.stderr).toContain("src/routes/auth.js#router.post('/auth/login')$0");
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
