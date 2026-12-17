import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, copyFixture } from './helpers.ts';

const DERIVE = 'packages/engine/src/derive.js#derive';
const MAP = '../maps/ws.cgraph';

/** The project, its map and the shell each in their own folder: `ws`, `maps`, `elsewhere`. */
const apart = async () => {
  const project = copyFixture('query-map-elsewhere', 'ws');
  const parent = dirname(project);
  const elsewhere = join(parent, 'elsewhere');
  mkdirSync(elsewhere);
  const scan = await clario(['scan', '-o', MAP], { cwd: project });
  expect(scan.code).toBe(0);
  return { project, parent, elsewhere, map: join(parent, 'maps', 'ws.cgraph') };
};

/** The map as a clario that predates `project.packages` wrote it. */
const makeLegacy = (map: string) => {
  const doc = JSON.parse(readFileSync(map, 'utf8'));
  delete doc.project.packages;
  doc.formatVersion = '1.1.0';
  writeFileSync(map, `${JSON.stringify(doc, null, 2)}\n`);
};

describe('a map kept apart from its project, read from a third folder', () => {
  it('query lists the caller in another workspace package', async () => {
    const { elsewhere } = await apart();
    const result = await clario(['query', 'callers', DERIVE, '--file', MAP], { cwd: elsewhere });
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      'Callers of derive (packages/engine/src/derive.js:1)\n  build  packages/app/src/main.js:4  call\n',
    );
  });

  it('context lists the same caller', async () => {
    const { elsewhere } = await apart();
    const result = await clario(['context', DERIVE, '--file', MAP], { cwd: elsewhere });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Callers\n- build (packages/app/src/main.js:4)\n');
  });

  it('records each package that holds a file by its folder in the project, with no path from this machine', async () => {
    const { parent, map } = await apart();
    const text = readFileSync(map, 'utf8');
    expect(JSON.parse(text).project.packages).toEqual([
      { name: '@acme/app', folder: 'packages/app' },
      { name: '@acme/engine', folder: 'packages/engine' },
    ]);
    expect(text).not.toContain(parent.replaceAll('\\', '\\\\'));
    expect(text).not.toContain(parent.replaceAll('\\', '/'));
  });

  it('still reads an older map from inside its project', async () => {
    const { project, map } = await apart();
    makeLegacy(map);
    const result = await clario(['query', 'callers', DERIVE, '--file', MAP], { cwd: project });
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('  build  packages/app/src/main.js:4  call\n');
  });

  it('says why cross-package calls are missing when an older map is read away from its project', async () => {
    const { elsewhere, map } = await apart();
    makeLegacy(map);
    const query = await clario(['query', 'callers', DERIVE, '--file', MAP], { cwd: elsewhere });
    expect(query.code).toBe(0);
    expect(query.stderr).toContain("doesn't list its packages");
    expect(query.stderr).toContain('clario scan');
    const context = await clario(['context', DERIVE, '--file', MAP], { cwd: elsewhere });
    expect(context.stderr).toContain("doesn't list its packages");
  });

  it('stays quiet about packages when the question does not need them', async () => {
    const { elsewhere, map } = await apart();
    makeLegacy(map);
    const result = await clario(['context', '--file', MAP], { cwd: elsewhere });
    expect(result.stderr).toBe('');
  });
});
