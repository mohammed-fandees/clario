import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageFolders } from '../src/alias.ts';
import { tempDir } from './view/support.ts';

describe('packageFolders', () => {
  it('reads package.json only from inside the project, whatever the map says', () => {
    const base = tempDir();
    const project = join(base, 'project');
    mkdirSync(join(project, 'src'), { recursive: true });
    mkdirSync(join(base, 'other', 'engine'), { recursive: true });
    writeFileSync(join(base, 'other', 'engine', 'package.json'), '{"name":"@acme/engine"}');
    writeFileSync(join(project, 'package.json'), '{"name":"@acme/app"}');

    const folders = packageFolders(project, [
      { id: '../other/engine/derive.js' },
      { id: 'src/main.js' },
    ]);

    expect([...folders]).toEqual([['@acme/app', '']]);
  });

  it('ignores absolute module ids', () => {
    const base = tempDir();
    mkdirSync(join(base, 'abs'), { recursive: true });
    writeFileSync(join(base, 'abs', 'package.json'), '{"name":"@acme/abs"}');
    const id = `${join(base, 'abs', 'x.js').replaceAll('\\', '/')}`;
    expect(packageFolders(join(base, 'project'), [{ id }]).size).toBe(0);
  });
});
