import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CgraphDocument, parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

/** `count` functions of its own for a component to call, and the calls. */
const busy = (name: string, count: number) => {
  const names = Array.from({ length: count }, (_, i) => `${name}Work${i}`);
  return {
    calls: names.map((item) => `  ${item}();`).join('\n'),
    functions: names.map((item) => `function ${item}() {}`).join('\n'),
  };
};
const component = (name: string, count: number, markup: string) => {
  const { calls, functions } = busy(name, count);
  return `export function ${name}() {\n${calls}\n  return ${markup};\n}\n${functions}\n`;
};
const FILES = {
  'package.json': '{"name":"app"}',
  'src/sheet.jsx': component('Sheet', 26, 'null'),
  'src/panel.jsx': `import { Sheet } from './sheet.jsx';\n${component('Panel', 30, '<Sheet />')}`,
  'src/main.jsx': `import { useState } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport { Panel } from './panel.jsx';\n${component('Page', 5, '<Panel title="x" />')}createRoot(document.body).render(<Page />);\n`,
};
const scanned = async (more: Record<string, string> = {}) => {
  const dir = writeProject({ ...FILES, ...more });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')) as CgraphDocument;
  return { dir, doc };
};

describe('views in a map', () => {
  it('are written for a long path, and the map stays valid', async () => {
    const { doc } = await scanned();
    expect(doc.views?.map((view) => view.id)).toEqual(['view:Panel', 'view:Sheet']);
    const parsed = parseCgraph(doc);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
  });

  it('are left out when the config turns them off, and follow the sizes it sets', async () => {
    const off = await scanned({ 'clario.config.json': '{ "views": false }' });
    expect(off.doc.views).toBeUndefined();
    const larger = await scanned({ 'clario.config.json': '{ "views": { "minSteps": 28 } }' });
    expect(larger.doc.views?.map((view) => view.name)).toEqual(['Panel']);
  });

  it.each([
    '{ "views": true }',
    '{ "views": { "minSteps": 0 } }',
    '{ "views": { "splitOver": "x" } }',
  ])('refuse a config that makes no sense: %s', async (config) => {
    const dir = writeProject({ ...FILES, 'clario.config.json': config });
    const result = await clario(['scan'], { cwd: dir });
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('views');
  });
});

describe('clario context with views', () => {
  it('stops a long path at its views and says how to go on', async () => {
    const { dir } = await scanned();
    const { stdout } = await clario(['context', 'App start'], { cwd: dir });
    expect(stdout).toContain('- Page -> Panel (title="x") [renders, view] src/panel.jsx:2');
    expect(stdout).not.toContain('PanelWork0');
    expect(stdout).toContain('or add --whole for all in place:\n- view:Panel (31 steps)\n');
  });

  it('prints one view, with where it shows and the views in it', async () => {
    const { dir } = await scanned();
    const { stdout } = await clario(['context', 'view:Sheet'], { cwd: dir });
    expect(stdout.startsWith('# Sheet\nView on Panel\nStarts at Sheet (src/sheet.jsx:1)\n')).toBe(
      true,
    );
    expect(stdout).toContain('SheetWork25');
  });

  it('puts everything back with --whole', async () => {
    const { dir } = await scanned();
    const { stdout } = await clario(['context', 'App start', '--whole'], { cwd: dir });
    for (const name of ['PageWork0', 'PanelWork0', 'SheetWork25']) expect(stdout).toContain(name);
    expect(stdout).not.toContain('view');
  });

  it('points from a function to its view', async () => {
    const { dir } = await scanned();
    const { stdout } = await clario(['context', 'Panel'], { cwd: dir });
    expect(stdout).toContain('Its whole path: clario context view:Panel');
  });
});

describe('clario impact with views', () => {
  it('says which view of an action a change is in', async () => {
    const dir = writeProject(FILES);
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir });
    git('init', '-q');
    git('add', '.');
    git('commit', '-qm', 'one');
    const file = join(dir, 'src/sheet.jsx');
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replace(
        'function SheetWork3() {}',
        'function SheetWork3() { return 1; }',
      ),
    );
    const text = await clario(['impact', '-b', 'HEAD'], { cwd: dir });
    expect(text.stdout).toContain('Actions: App start in Panel > Sheet\n');
    const markdown = await clario(['impact', '-b', 'HEAD', '-m'], { cwd: dir });
    expect(markdown.stdout).toContain('- `App start` in `Panel > Sheet`');
    const json = await clario(['impact', '-b', 'HEAD', '-j'], { cwd: dir });
    expect(JSON.parse(json.stdout).within).toEqual({ 'act:App start': ['Panel', 'Sheet'] });
  });
});
