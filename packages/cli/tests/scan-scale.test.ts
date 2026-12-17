import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const FILES = 3000;
/**
 * Loose on purpose: with thousands of small files a scan is mostly file reads, which are slow on
 * some disks and under load. The test that guards the algorithm is core's tests/derive/scale.test.ts.
 */
const LIMIT_MS = 90_000;

describe('clario scan on a project with thousands of files', () => {
  it(`scans ${FILES} files, ${FILES} actions, within ${LIMIT_MS / 1000} seconds`, async () => {
    const files: Record<string, string> = { 'package.json': '{"name":"many"}' };
    for (let i = 0; i < FILES; i++) {
      files[`src/m${i}.js`] =
        `import { f } from './m${(i + 1) % FILES}.js';\nexport function g${i}() { f(); }\nexport function f() {}\n`;
    }
    const dir = writeProject(files);

    const started = performance.now();
    const result = await clario(['scan'], { cwd: dir });
    const elapsed = performance.now() - started;

    expect(result.code).toBe(0);
    const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
    expect(doc.stats).toMatchObject({ modules: FILES, nodes: FILES * 2, actions: FILES });
    expect(elapsed).toBeLessThan(LIMIT_MS);
  }, 240_000);
});
