import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach } from 'vitest';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'clario-view-'));
  made.push(dir);
  return dir;
}

export function writeTree(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** A directory link; a junction on Windows, since that needs no special privilege. */
export function linkDir(target: string, link: string): void {
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

/** A project with a map listing two modules, plus a secret just outside it. */
export function project(): { root: string; outside: string; graphFile: string } {
  const base = tempDir();
  const root = join(base, 'project');
  const outside = join(base, 'outside');
  writeTree(root, {
    'src/a.js': 'export const a = 1;\nexport const b = 2;\nexport const c = 3;\n',
    'src/big.js': `${'x'.repeat(3_000_000)}\n`,
    '.env': 'SECRET=1\n',
    'package.json': '{}\n',
    'project.cgraph': JSON.stringify({
      format: 'cgraph',
      modules: [{ id: 'src/a.js' }, { id: 'src/big.js' }, { id: 'src/out/secret.js' }],
    }),
  });
  writeTree(outside, { 'secret.js': 'TOP SECRET\n', 'note.txt': 'private\n' });
  return { root, outside, graphFile: join(root, 'project.cgraph') };
}

/** A built viewer, reduced to what the server needs: an index page and an asset. */
export function fakeAssets(): { dir: string; secretBeside: string } {
  const base = tempDir();
  const dir = join(base, 'viewer');
  writeTree(dir, {
    'index.html':
      '<!doctype html><title>Clario</title><script>document.documentElement.dataset.t = "x";</script><div id="root"></div>\n',
    'assets/app.js': 'console.log("app");\n',
    'assets/app.css': 'body{}\n',
    'assets/font.woff2': 'wOF2',
  });
  writeTree(base, { 'secret.txt': 'beside the assets\n' });
  return { dir, secretBeside: join(base, 'secret.txt') };
}

export async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}
