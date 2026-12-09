import { join, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isInside, PathMissing, PathRejected, resolveInside } from '../../src/view/paths.ts';
import { linkDir, project, tempDir, writeTree } from './support.ts';

describe('resolveInside', () => {
  it('gives the real path of a file inside the root', async () => {
    const { root } = project();
    const found = await resolveInside(root, 'src/a.js');
    expect(found.endsWith(join('src', 'a.js'))).toBe(true);
  });

  it('accepts a leading ./ and repeated slashes', async () => {
    const { root } = project();
    await expect(resolveInside(root, './src//a.js')).resolves.toBeTypeOf('string');
  });

  it.each([
    ['empty', ''],
    ['the folder itself', '.'],
    ['parent', '..'],
    ['parent file', '../outside/secret.js'],
    ['buried parent', 'src/../../outside/secret.js'],
    ['parent that returns inside', 'src/../src/a.js'],
    ['windows parent', 'src\\..\\..\\outside\\secret.js'],
    ['absolute posix', '/etc/passwd'],
    ['absolute windows drive', 'C:\\Windows\\win.ini'],
    ['absolute windows drive with slash', 'C:/Windows/win.ini'],
    ['unc path', '\\\\server\\share\\x.js'],
    ['null byte', 'src/a.js\0.txt'],
    ['encoded dots', '%2e%2e/outside/secret.js'],
    ['encoded dots, upper case', '%2E%2E/outside/secret.js'],
    ['encoded slash', 'src%2f..%2f..%2foutside%2fsecret.js'],
    ['encoded backslash', 'src%5c..%5coutside'],
    ['encoded dot in a name', 'src/a%2ejs'],
  ])('rejects %s', async (_name, requested) => {
    const { root } = project();
    await expect(resolveInside(root, requested)).rejects.toBeInstanceOf(PathRejected);
  });

  it('rejects a path that goes out through a link, even though it looks inside', async () => {
    const { root, outside } = project();
    linkDir(outside, join(root, 'src', 'out'));
    await expect(resolveInside(root, 'src/out/secret.js')).rejects.toBeInstanceOf(PathRejected);
  });

  it('accepts a link that points to somewhere else inside the root', async () => {
    const { root } = project();
    linkDir(join(root, 'src'), join(root, 'alias'));
    await expect(resolveInside(root, 'alias/a.js')).resolves.toBeTypeOf('string');
  });

  it('works when the root itself is reached through a link', async () => {
    const { root } = project();
    const front = join(tempDir(), 'front');
    linkDir(root, front);
    await expect(resolveInside(front, 'src/a.js')).resolves.toBeTypeOf('string');
  });

  it('says a file that is not there is missing, not unsafe', async () => {
    const { root } = project();
    await expect(resolveInside(root, 'src/nope.js')).rejects.toBeInstanceOf(PathMissing);
  });

  it('says a folder is missing too, since only files are served', async () => {
    const { root } = project();
    await expect(resolveInside(root, 'src')).rejects.toBeInstanceOf(PathMissing);
  });

  it('does not let a sibling folder with the same prefix pass as inside', async () => {
    const base = tempDir();
    writeTree(base, { 'app/x.js': '1', 'app-secrets/y.js': '2' });
    await expect(resolveInside(join(base, 'app'), '../app-secrets/y.js')).rejects.toBeInstanceOf(
      PathRejected,
    );
  });
});

describe('isInside', () => {
  it('is false for the root itself, a sibling, and a parent', () => {
    expect(isInside('/a/b', '/a/b')).toBe(false);
    expect(isInside('/a/b', '/a/bc/x')).toBe(false);
    expect(isInside('/a/b', '/a')).toBe(false);
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
  });

  it('is false for a file on another drive, where the relative path is absolute', () => {
    expect(isInside('C:/work/app', 'D:/secrets/x.js', win32)).toBe(false);
    expect(isInside('C:/work/app', 'C:/work/app/src/x.js', win32)).toBe(true);
  });
});
