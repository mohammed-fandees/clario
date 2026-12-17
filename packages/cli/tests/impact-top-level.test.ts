import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, git, writeProject } from './helpers.ts';

const files = {
  'package.json': '{"name":"limits","type":"module","dependencies":{"express":"^5.1.0"}}',
  'src/limits.js': 'export const MAX_ITEMS = 10;\nexport const UNUSED = 1;\n',
  'src/app.js': [
    "import { Router } from 'express';",
    "import { MAX_ITEMS } from './limits.js';",
    '',
    'const LIMIT = 5;',
    'const DOUBLE = LIMIT * 2;',
    '',
    'export const router = Router();',
    '',
    'export function check(value) {',
    '  return value > DOUBLE;',
    '}',
    '',
    'export function capped(list) {',
    '  return list.slice(0, MAX_ITEMS);',
    '}',
    '',
    "router.get('/check', (req, res) => res.json(check(req.query.n)));",
    "router.get('/list', (req, res) => res.json(capped(req.query.l)));",
    '',
  ].join('\n'),
};

const repo = () => {
  const dir = writeProject(files);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};

const edit = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  writeFileSync(path, readFileSync(path, 'utf8').replace(from, to));
};

describe('clario impact: top-level declarations', () => {
  it('maps a changed module-level const to the actions that read it', async () => {
    const dir = repo();
    edit(dir, 'src/app.js', 'const LIMIT = 5;', 'const LIMIT = 500;');
    const result = await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir });
    const parsed = JSON.parse(result.stdout);
    // The file also runs code at its top level, so its <module> node changes with the const.
    expect(parsed.changed).toEqual(['src/app.js#<module>', 'src/app.js#check']);
    expect(parsed.actions).toEqual(['act:GET /check']);
    expect(parsed.topLevel).toEqual([
      { file: 'src/app.js', names: ['DOUBLE', 'LIMIT'], readers: ['src/app.js#check'] },
    ]);
  });

  it('says so in text, with the names', async () => {
    const dir = repo();
    edit(dir, 'src/app.js', 'const LIMIT = 5;', 'const LIMIT = 500;');
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.stdout).toBe(`1 file changed, touching 2 functions.
Actions: GET /check
Features: Check
Top-level code changed in src/app.js (DOUBLE, LIMIT), read by 1 function.
`);
  });

  it('follows an exported const into the files that import it', async () => {
    const dir = repo();
    edit(dir, 'src/limits.js', 'MAX_ITEMS = 10', 'MAX_ITEMS = 1000');
    const parsed = JSON.parse(
      (await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir })).stdout,
    );
    expect(parsed.actions).toEqual(['act:GET /list']);
    expect(parsed.changed).toEqual(['src/app.js#capped']);
  });

  it('does not say "no actions" when a changed const is read by nothing', async () => {
    const dir = repo();
    edit(dir, 'src/limits.js', 'UNUSED = 1', 'UNUSED = 2');
    const result = await clario(['impact', '--base', 'HEAD'], { cwd: dir });
    expect(result.stdout).toBe(
      'No functions changed. Top-level code changed in src/limits.js (UNUSED), and no function in the map reads it.\n',
    );
  });

  it('puts the same line in the pull request comment', async () => {
    const dir = repo();
    edit(dir, 'src/app.js', 'const LIMIT = 5;', 'const LIMIT = 500;');
    const result = await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir });
    expect(result.stdout).toContain(
      'Top-level code changed in `src/app.js` (`DOUBLE`, `LIMIT`), read by 1 function.',
    );
  });

  it('leaves a change inside a function to the function alone', async () => {
    const dir = repo();
    edit(dir, 'src/app.js', 'return value > DOUBLE;', 'return value >= DOUBLE;');
    const parsed = JSON.parse(
      (await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir })).stdout,
    );
    expect(parsed.changed).toEqual(['src/app.js#check']);
    expect(parsed).not.toHaveProperty('topLevel');
  });
});

describe('clario impact: changed configuration files', () => {
  it('lists a changed config file the map does not cover, in JSON and text', async () => {
    const dir = repo();
    edit(dir, 'package.json', '"express":"^5.1.0"', '"express":"^5.2.0"');
    writeFileSync(join(dir, 'README.md'), '# notes\n');
    const json = JSON.parse(
      (await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir })).stdout,
    );
    expect(json.config).toEqual(['package.json']);

    const text = (await clario(['impact', '--base', 'HEAD'], { cwd: dir })).stdout;
    expect(text).toContain('Configuration changed, not mapped: package.json.');
    expect(text).not.toContain('README.md');
  });

  it('says nothing when no config file changed', async () => {
    const dir = repo();
    edit(dir, 'src/app.js', 'const LIMIT = 5;', 'const LIMIT = 500;');
    const json = JSON.parse(
      (await clario(['impact', '--base', 'HEAD', '--json'], { cwd: dir })).stdout,
    );
    expect(json.config).toBeUndefined();
  });

  it('puts it in the pull request comment, in a code span', async () => {
    const dir = repo();
    edit(dir, 'package.json', '"limits"', '"limits2"');
    const out = (await clario(['impact', '--base', 'HEAD', '--markdown'], { cwd: dir })).stdout;
    expect(out).toContain('Configuration changed, not mapped: `package.json`.');
  });
});
