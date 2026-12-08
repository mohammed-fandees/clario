import { describe, expect, it } from 'vitest';
import { clario, copyFixture, writeProject } from './helpers.ts';

const scanned = async () => {
  const dir = copyFixture('express-auth');
  await clario(['scan'], { cwd: dir });
  return dir;
};

describe('clario context', () => {
  it('prints a compact digest of a feature: its actions, entry points and steps', async () => {
    const dir = await scanned();
    const result = await clario(['context', 'auth'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`# Auth
Feature · 2 actions · grouped by route prefix

## POST /auth/login
Starts at router.post('/auth/login')$0 (src/routes/auth.js:8)
- router.post('/auth/login')$0 -> AuthService.login (email=req.body.email, password=req.body.password) [await] src/services/auth.js:9
  - AuthService.login -> findByEmail (email) [await] src/repo/users.js:5
  - AuthService.login -> bcrypt compare (password, user.passwordHash) [await, external]
  - AuthService.login -> signToken (payload={ sub: user.id }) src/lib/token.js:5
    - signToken -> jsonwebtoken sign (payload, SECRET, { expiresIn: '1h' }) [external]
Left out as noise: log (src/lib/logger.js:1)

## POST /auth/logout
Starts at router.post('/auth/logout')$0 (src/routes/auth.js:13)
- router.post('/auth/logout')$0 -> AuthService.logout (userId=req.user.id) src/services/auth.js:20
`);
  });

  it('prints one action when the name is an action', async () => {
    const dir = await scanned();
    const result = await clario(['context', 'POST /auth/logout'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout.startsWith('# POST /auth/logout\nAction in Auth')).toBe(true);
    expect(result.stdout).not.toContain('findByEmail');
  });

  it('matches names without caring about case or the feat:/act: prefix', async () => {
    const dir = await scanned();
    const a = await clario(['context', 'AUTH'], { cwd: dir });
    const b = await clario(['context', 'feat:auth'], { cwd: dir });
    const c = await clario(['context', 'act:POST /auth/login'], { cwd: dir });
    expect(a.stdout).toBe(b.stdout);
    expect(c.code).toBe(0);
  });

  it('gives an overview of the whole project when no name is given', async () => {
    const dir = await scanned();
    const result = await clario(['context'], { cwd: dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(`# express-auth
javascript · 1 feature · 2 actions

## Auth
- POST /auth/login
- POST /auth/logout

Ask for one with: clario context <feature or action>
`);
  });

  it('tells apart actions that share a name, and asks which one is meant', async () => {
    const dir = writeProject({
      'package.json': '{"name":"twins"}',
      'src/jobs/run.js': 'export function run() {}\n',
      'src/tasks/run.js': 'export function run() {}\n',
    });
    await clario(['scan'], { cwd: dir });

    const overview = await clario(['context'], { cwd: dir });
    expect(overview.stdout).toContain('- run (src/jobs/run.js:1)\n');
    expect(overview.stdout).toContain('- run (src/tasks/run.js:1)\n');

    const ambiguous = await clario(['context', 'run'], { cwd: dir });
    expect(ambiguous.code).toBe(1);
    expect(ambiguous.stderr).toBe(
      '"run" matches 2 actions. Pick one by id:\n  act:run  src/jobs/run.js:1\n  act:run~2  src/tasks/run.js:1\n',
    );

    const picked = await clario(['context', 'act:run~2'], { cwd: dir });
    expect(picked.code).toBe(0);
    expect(picked.stdout).toContain('Starts at run (src/tasks/run.js:1)');
  });

  it('lists what exists when the name matches nothing', async () => {
    const dir = await scanned();
    const result = await clario(['context', 'billing'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('No feature or action called "billing"');
    expect(result.stderr).toContain('Features: auth');
    expect(result.stderr).toContain('POST /auth/login');
  });

  it('points at scan when there is no map yet', async () => {
    const dir = copyFixture('express-auth');
    const result = await clario(['context', 'auth'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('clario scan');
  });
});
