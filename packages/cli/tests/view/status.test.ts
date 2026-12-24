import { createHash } from 'node:crypto';
import { appendFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createMapStatus } from '../../src/view/status.ts';
import { tempDir, writeTree } from './support.ts';

const sha1 = (text: string) => `sha1:${createHash('sha1').update(text).digest('hex')}`;
const FILES = { 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 2;\n' };

function mapped(files: Record<string, string> = FILES) {
  const root = tempDir();
  const graphFile = join(root, 'project.cgraph');
  writeTree(root, files);
  const write = (extra: object = {}) =>
    writeFileSync(
      graphFile,
      JSON.stringify({
        modules: Object.entries(files).map(([id, text]) => ({ id, hash: sha1(text) })),
        ...extra,
      }),
    );
  write();
  return { root, graphFile, write, status: createMapStatus(root, graphFile) };
}

const quiet = { changed: [], added: [], removed: [] };

describe('createMapStatus', () => {
  it('has nothing to say right after a scan', async () => {
    expect(await mapped().status()).toMatchObject(quiet);
  });

  it('names files edited, added and deleted since the scan', async () => {
    const { root, status } = mapped();
    appendFileSync(join(root, 'src/a.js'), '// edited\n');
    rmSync(join(root, 'src/b.js'));
    writeTree(root, { 'src/c.js': 'export const c = 3;\n' });
    expect(await status()).toMatchObject({
      changed: ['src/a.js'],
      added: ['src/c.js'],
      removed: ['src/b.js'],
    });
  });

  it('goes by content: touching a file, or undoing an edit, is no change', async () => {
    const { root, status } = mapped();
    const file = join(root, 'src/a.js');
    utimesSync(file, new Date(), new Date(Date.now() + 60_000));
    expect(await status()).toMatchObject(quiet);
    writeFileSync(file, 'other\n');
    expect((await status())?.changed).toEqual(['src/a.js']);
    writeFileSync(file, FILES['src/a.js']);
    expect(await status()).toMatchObject(quiet);
  });

  it('leaves out new files a scan would skip', async () => {
    const { root, status } = mapped();
    writeTree(root, { 'node_modules/x/index.js': '1', 'tests/a.test.js': '1', 'notes.md': 'x' });
    expect(await status()).toMatchObject(quiet);
  });

  it('gives a new version once the map is written again', async () => {
    const { status, write } = mapped();
    const first = (await status())?.version;
    expect((await status())?.version).toBe(first);
    write({ marker: 'second scan' });
    expect((await status())?.version).not.toBe(first);
  });

  it('claims nothing about a map kept away from its project', async () => {
    const { root, status } = mapped();
    rmSync(join(root, 'src'), { recursive: true });
    writeTree(root, { 'other.js': '1' });
    expect(await status()).toMatchObject(quiet);
  });

  it('never follows a name out of the project folder', async () => {
    const { graphFile, status } = mapped();
    writeFileSync(
      graphFile,
      JSON.stringify({
        modules: [
          { id: 'src/a.js', hash: sha1(FILES['src/a.js']) },
          { id: 'src/b.js', hash: sha1(FILES['src/b.js']) },
          { id: '../outside.js', hash: 'sha1:0' },
        ],
      }),
    );
    expect(await status()).toMatchObject(quiet);
  });

  it('is undefined while the map is missing or half written', async () => {
    const { graphFile, status } = mapped();
    writeFileSync(graphFile, '{"modules": [');
    expect(await status()).toBeUndefined();
    rmSync(graphFile);
    expect(await status()).toBeUndefined();
  });
});
