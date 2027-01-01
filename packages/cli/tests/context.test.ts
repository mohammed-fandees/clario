import { describe, expect, it } from 'vitest';
import { clario, copyFixture, writeProject } from './helpers.ts';

const scanned = async () => {
  const dir = copyFixture('express-auth');
  await clario(['scan'], { cwd: dir });
  return dir;
};

describe('clario context on a call it could not follow', () => {
  it('names the call, since the target has no name', async () => {
    const dir = writeProject({
      'package.json': '{"name":"lost"}',
      'src/run.js': 'export function run(table, key) {\n  table[key]();\n}\n',
    });
    await clario(['scan'], { cwd: dir });
    const result = await clario(['context', 'run'], { cwd: dir });
    expect(result.stdout).toContain('- run -> <dynamic> [dynamic table[]] src/run.js');
  });
});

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
Starts at requireUser (src/middleware/session.js:3), answered by router.post('/auth/logout')$0 (src/routes/auth.js:13)
- requireUser -> verifyToken (token=header.replace('Bearer ', '')) src/lib/token.js:7
  - verifyToken -> jsonwebtoken verify (token, SECRET) [external]
- requireUser -> router.post('/auth/logout')$0 [next] src/routes/auth.js:13
  - router.post('/auth/logout')$0 -> AuthService.logout (userId=req.user.id) src/services/auth.js:20
`);
  });

  it('says which routes a middleware and what it calls are reached from', async () => {
    const dir = await scanned();
    const guard = await clario(['context', 'requireUser'], { cwd: dir });
    expect(guard.stdout).toContain('Reached from\n- POST /auth/logout: requireUser\n');
    const inner = await clario(['context', 'verifyToken'], { cwd: dir });
    expect(inner.stdout).toContain('- POST /auth/logout: requireUser -> verifyToken\n');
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
    expect(overview.stdout).toContain('- run (jobs)\n');
    expect(overview.stdout).toContain('- run (tasks)\n');

    const ambiguous = await clario(['context', 'run'], { cwd: dir });
    expect(ambiguous.code).toBe(1);
    expect(ambiguous.stderr).toBe(
      '"run" matches 2 actions. Pick one by id:\n  act:run (jobs)  src/jobs/run.js:1\n  act:run (tasks)  src/tasks/run.js:1\n',
    );

    const picked = await clario(['context', 'run (tasks)'], { cwd: dir });
    expect(picked.code).toBe(0);
    expect(picked.stdout).toContain('Starts at run (src/tasks/run.js:1)');
  });

  it('lists what exists when the name matches nothing', async () => {
    const dir = await scanned();
    const result = await clario(['context', 'billing'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('No feature, action or function called "billing"');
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

describe('clario context for a function', () => {
  const workspace = async () => {
    const dir = copyFixture('link-workspace');
    await clario(['scan'], { cwd: dir });
    return dir;
  };

  it('shows where it is, who calls it, what it calls and the entry point that gets there', async () => {
    const dir = await scanned();
    const result = await clario(['context', 'signToken'], { cwd: dir });
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(`# signToken
Function at src/lib/token.js:5

Callers
- AuthService.login (src/services/auth.js:15)

Calls
- jsonwebtoken sign

Reached from
- POST /auth/login: router.post('/auth/login')$0 -> AuthService.login -> signToken
`);
  });

  it('follows calls through a package, asked by path or by package id', async () => {
    const dir = await workspace();
    const byPath = await clario(['context', 'src/add.js#add'], { cwd: dir });
    const byAlias = await clario(['context', 'pkg:@acme/math#add'], { cwd: dir });
    expect(byPath.stderr).toBe('');
    expect(byPath.stdout).toBe(`# add
Function at packages/math/src/add.js:1

Callers
- total (packages/app/src/main.js:4)

Calls nothing

Reached from
- acme: <module> -> total -> add
`);
    expect(byAlias.stdout).toBe(byPath.stdout);
  });

  it('says in one line that no entry point reaches it', async () => {
    const dir = await workspace();
    const result = await clario(['context', 'orphan'], { cwd: dir });
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(`# orphan
Function at packages/math/src/add.js:7

No callers found
Calls nothing

not reached from any detected entry point
`);
  });

  it('lists the matches and stops when a name is shared', async () => {
    const dir = await workspace();
    const result = await clario(['context', 'check'], { cwd: dir });
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      '"check" matches 2 functions. Pick one by id:\n  packages/math/src/add.js#check  packages/math/src/add.js:9\n  packages/math/src/scale.js#check  packages/math/src/scale.js:5\n',
    );
  });

  it('keeps long lists short', async () => {
    const callers = Array.from(
      { length: 12 },
      (_, i) => `export function c${i + 10}() {\n  hub();\n}`,
    );
    const dir = writeProject({
      'package.json': '{"name":"busy"}',
      'src/hub.js': `function hub() {}\n${callers.join('\n')}\n`,
      'src/a.js': 'function same() {}\n',
      'src/b.js': 'function same() {}\n',
      'src/c.js': 'function same() {}\n',
      'src/d.js': 'function same() {}\n',
      'src/e.js': 'function same() {}\n',
      'src/f.js': 'function same() {}\n',
    });
    await clario(['scan'], { cwd: dir });
    const hub = await clario(['context', 'src/hub.js#hub'], { cwd: dir });
    expect(hub.stdout).toContain('- c19 (src/hub.js:30)\n+2 more\n');
    expect(hub.stdout).not.toContain('c20');

    expect(hub.stdout).toContain('- c19: c19 -> hub\n+2 more\n');

    const shared = await clario(['context', 'same'], { cwd: dir });
    expect(shared.stderr).toContain('"same" matches 6 functions');
    expect(shared.stderr).toContain('src/e.js#same  src/e.js:1\n+1 more\n');
    expect(shared.stderr).not.toContain('src/f.js');
  });
});

describe('an action started from more than one place', () => {
  it('says so, and where each one is', async () => {
    const fields = ['a', 'b', 'c'].map(
      (name) => `      <input onChange={(e) => patch({ ${name}: e.target.value })} />`,
    );
    const dir = writeProject({
      'package.json': '{"name":"form"}',
      'src/form.jsx': `import { useState } from 'react';\nexport function Form() {\n  const [draft, setDraft] = useState({});\n  const patch = (part) => send({ ...draft, ...part });\n  return (\n    <>\n${fields.join('\n')}\n    </>\n  );\n}\nfunction send() {}\n`,
    });
    await clario(['scan'], { cwd: dir });
    const { stdout } = await clario(['context', 'Form · change: patch'], { cwd: dir });
    expect(stdout).toContain(
      'Also started by 2 more that do the same: src/form.jsx:8, src/form.jsx:9\n',
    );
    expect((await clario(['context'], { cwd: dir })).stdout).toContain(
      '- Form · change: patch ×3\n',
    );
  });
});
