import type { DetectedEntry } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { start } from '../src/plugins/start.ts';
import { graphOf, importer, node } from './helpers.ts';

const init = (file: string) => `${file}#<module>`;

/** Files that each run a function of their own at the top level. */
const project = (files: string[], modules: Parameters<typeof graphOf>[2] = []) =>
  graphOf(
    files.flatMap((file) => [node(init(file), 'module-init'), node(`${file}#run`, 'function')]),
    files.map((file) => ({ from: init(file), to: `${file}#run`, kind: 'call' })),
    modules,
  );
const names = (files: string[], found: DetectedEntry[] = [], graph = project(files)) =>
  start.detect?.({ graph, calls: [], active: files, found }).map((entry) => entry.name);

describe('start', () => {
  it('starts a file that does something and that nobody imports', () => {
    expect(
      start.detect?.({
        graph: project(['scripts/seed.ts']),
        calls: [],
        active: ['scripts/seed.ts'],
        found: [],
      }),
    ).toEqual([
      {
        node: 'scripts/seed.ts#<module>',
        name: 'seed',
        trigger: { kind: 'bin', detector: 'start' },
      },
    ]);
  });

  it('leaves out a file another one imports, unless it only imports itself', () => {
    const files = ['src/a.ts', 'src/b.ts'];
    const imports = [importer('src/main.ts', 'src/a.ts'), importer('src/b.ts', 'src/b.ts')];
    expect(names(files, [], project(files, imports))).toEqual(['b']);
  });

  it('leaves out a file that only declares things', () => {
    expect(start.detect?.({ graph: project(['src/a.ts']), calls: [], found: [] })).toEqual([]);
  });

  it('leaves out a file that leads nowhere new', () => {
    const entry = (id: string): DetectedEntry => ({
      node: id,
      name: id,
      trigger: { kind: 'export', detector: 'probe' },
    });
    expect(names(['src/a.ts'], [entry('src/a.ts#run')])).toEqual([]);
    expect(names(['src/a.ts'], [entry(init('src/a.ts'))])).toEqual([]);
    const outside = graphOf(
      [node(init('eslint.config.js'), 'module-init'), node('pkg:eslint#config', 'external')],
      [{ from: init('eslint.config.js'), to: 'pkg:eslint#config', kind: 'call' }],
    );
    expect(names(['eslint.config.js'], [], outside)).toEqual([]);
  });

  it('counts a handler written in place as a function', () => {
    const graph = graphOf(
      [node(init('worker.ts'), 'module-init'), node("worker.ts#app.get('/')$0", 'callback')],
      [{ from: init('worker.ts'), to: "worker.ts#app.get('/')$0", kind: 'invokes' }],
    );
    expect(names(['worker.ts'], [], graph)).toEqual(['worker']);
  });

  it('names an index or main file with its folder', () => {
    expect(names(['src/client/main.ts', 'functions/invite/index.ts', 'index.js'])).toEqual([
      'client/main',
      'invite/index',
      'index',
    ]);
  });
});
