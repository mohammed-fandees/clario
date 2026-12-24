import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CgraphNode } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { unchangedCopies } from '../src/copies.ts';
import { clario, git, writeProject } from './helpers.ts';

const body = (indent = '') =>
  [
    'function warnIfMissing(row, name) {',
    '  if (row) return row;',
    "  const text = 'no ' + name;",
    '  console.warn(text);',
    '  report(text);',
    '  return null;',
    '}',
  ]
    .map((line) => `${indent}${line}`)
    .join('\n');
const file = (extra = '') => `export ${body()}\nfunction report() {}\n${extra}`;

const repo = (files: Record<string, string>) => {
  const dir = writeProject({ 'package.json': '{"name":"data"}', ...files });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
};
const edit = (dir: string, path: string, change: (text: string) => string) => {
  const target = join(dir, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, change(readFileSync(target, 'utf8')));
};
const impact = async (dir: string, ...args: string[]) =>
  (await clario(['impact', '--base', 'HEAD', ...args], { cwd: dir })).stdout;
const copiesIn = async (dir: string) => JSON.parse(await impact(dir, '--json')).copies;

const fix = (text: string) => text.replace('return null;', 'return undefined;');
const THREE = { 'src/a.js': file(), 'src/b.js': file(), 'src/c.js': file() };

describe('clario impact: copies left unchanged', () => {
  it('names the functions that were the same before the change', async () => {
    const dir = repo(THREE);
    edit(dir, 'src/a.js', fix);
    expect(await copiesIn(dir)).toEqual([
      {
        changed: 'src/a.js#warnIfMissing',
        copies: ['src/b.js#warnIfMissing', 'src/c.js#warnIfMissing'],
      },
    ]);
    expect(await impact(dir)).toContain(
      'warnIfMissing changed in src/a.js, but its copies in src/b.js and src/c.js did not.\n',
    );
    expect(await impact(dir, '--markdown')).toContain(
      '`warnIfMissing` changed in `src/a.js`, but its copies in `src/b.js` and `src/c.js` did not.',
    );
  });

  it('says nothing when every copy got the change', async () => {
    const dir = repo(THREE);
    for (const path of Object.keys(THREE)) edit(dir, path, fix);
    expect(await copiesIn(dir)).toBeUndefined();
  });

  it('names a copy once, however many of the others changed', async () => {
    const dir = repo(THREE);
    edit(dir, 'src/a.js', fix);
    edit(dir, 'src/b.js', fix);
    expect(await copiesIn(dir)).toEqual([
      { changed: 'src/a.js#warnIfMissing', copies: ['src/c.js#warnIfMissing'] },
    ]);
  });

  it('sees through indentation, and names the outer function, not what is inside it', async () => {
    const nested = `export function make() {\n${body('  ')}\n  return warnIfMissing;\n}\n`;
    const deeper = `export function make() {\n${body('    ')}\n  return warnIfMissing;\n}\n`;
    const dir = repo({ 'src/a.js': nested, 'src/b.js': deeper });
    edit(dir, 'src/a.js', fix);
    expect(await copiesIn(dir)).toEqual([{ changed: 'src/a.js#make', copies: ['src/b.js#make'] }]);
  });

  it('says nothing when a change elsewhere in the file leaves the function alone', async () => {
    const dir = repo(THREE);
    edit(dir, 'src/a.js', (text) => `${text}export const other = () => 1;\n`);
    expect(await copiesIn(dir)).toBeUndefined();
  });

  it('says nothing when a copy is removed for a shared one, or moved to a new file', async () => {
    const dir = repo({ 'src/a.js': file(), 'src/b.js': file() });
    edit(dir, 'src/a.js', () => "export { warnIfMissing } from './b.js';\n");
    expect(await copiesIn(dir)).toBeUndefined();
    writeFileSync(join(dir, 'src/new.js'), file());
    rmSync(join(dir, 'src/b.js'));
    expect(await copiesIn(dir)).toBeUndefined();
  });

  it('asks for the old text only of a file that shares a function name with another', () => {
    const at = (id: string): CgraphNode => ({
      id,
      kind: 'function',
      name: id.slice(id.indexOf('#') + 1),
      module: id.slice(0, id.indexOf('#')),
      span: [1, 0, 9, 1],
    });
    const nodes = ['src/a.js#same', 'src/b.js#same', 'src/alone.js#alone'].map(at);
    const asked: string[] = [];
    const changes = [{ file: 'src/a.js' }, { file: 'src/alone.js' }];
    unchangedCopies('.', { nodes }, changes, (path) => {
      asked.push(path);
      return undefined;
    });
    expect(asked).toEqual(['src/a.js']);
  });

  it('leaves short functions out: many are the same by chance', async () => {
    const short = 'export function id(x) {\n  return x;\n}\n';
    const dir = repo({ 'src/a.js': short, 'src/b.js': short });
    edit(dir, 'src/a.js', (text) => text.replace('return x', 'return x + 1'));
    expect(await copiesIn(dir)).toBeUndefined();
  });
});
