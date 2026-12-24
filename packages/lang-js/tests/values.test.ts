import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CallSite, ValueRef } from '@clario/core';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const analyze = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-values-'));
  folders.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return analyzeProject({ root, files: Object.keys(files) });
};

/** The arguments of the only call to `use`, with variables followed to what they hold. */
const used = (files: Record<string, string>): ValueRef[] => {
  const sites = analyze(files).calls.filter((site: CallSite) => site.callee === 'use');
  expect(sites).toHaveLength(1);
  return (sites[0] as CallSite).args.map((arg) => {
    let value = arg;
    while (value.kind === 'binding' && value.init) value = value.init;
    return value;
  });
};

describe('values at a call', () => {
  it('works constant strings out, and leaves what it cannot tell as written', () => {
    const text = `
      const API = '/api';
      const paths = { users: \`\${API}/users\` };
      use(paths.users, API + '/v1' + '/x', \`\${process.env.BASE}/y\`, 1 + 2);
    `;
    expect(used({ 'a.js': text })).toEqual([
      { kind: 'string', value: '/api/users' },
      { kind: 'string', value: '/api/v1/x' },
      // biome-ignore lint/suspicious/noTemplateCurlyInString: how an unknown part is written.
      { kind: 'string', value: '${process.env.BASE}/y' },
      { kind: 'unknown', text: '1 + 2' },
    ]);
  });

  it('reads lists, spreads included', () => {
    const text = `
      function a() {}
      function b() {}
      const both = [a, b];
      use([a, ...both]);
    `;
    const fn = (name: string) => ({ kind: 'function', node: `a.js#${name}` });
    expect(used({ 'a.js': text })[0]).toMatchObject({
      kind: 'list',
      items: [fn('a'), { kind: 'binding', init: { kind: 'list', items: [fn('a'), fn('b')] } }],
    });
  });

  it('names a parameter by its function and place', () => {
    expect(used({ 'a.js': 'export function setup(name, app) { use(app); }' })).toEqual([
      { kind: 'parameter', node: 'a.js#setup', index: 1 },
    ]);
  });

  it('says what a project function returns, from its last return that tells', () => {
    const files = {
      'make.js': `
        export function make(flag) {
          const list = () => { return 'inner'; };
          if (flag) return flag.other;
          return list;
        }
      `,
      'a.js': `import { make } from './make.js'; use(make(1));`,
    };
    expect(used(files)[0]).toMatchObject({
      kind: 'call',
      site: { target: 'make.js#make', result: { kind: 'function', node: 'make.js#make.list' } },
    });
  });

  it.each([
    'function again() { return again(); } use(again());',
    'function other() { return again(); } function again() { return other(); } use(again());',
  ])('ends on functions that return themselves: %s', (text) => {
    const [value] = used({ 'a.js': text });
    expect(value).toMatchObject({ kind: 'call', site: { target: 'a.js#again' } });
    expect(() => JSON.stringify(value)).not.toThrow();
  });

  it('follows a class property to its initializer or to what the constructor sets', () => {
    const text = `
      class Server {
        first = 'one';
        second: string;
        constructor() { this.second = 'two'; use(this.first, this.second); }
      }
      new Server();
    `;
    expect(used({ 'a.ts': text })).toEqual([
      { kind: 'string', value: 'one' },
      { kind: 'string', value: 'two' },
    ]);
  });
});

describe('a function that only imports a file', () => {
  const files = (load: string) => ({
    'page.js': 'export function Page() {}\nexport default function Main() {}\n',
    'a.js': `use(${load});`,
  });
  const loaded = (load: string) => {
    const [value] = used(files(load));
    return value?.kind === 'function' ? value.loads : value;
  };
  const page = { kind: 'function', node: 'page.js#Page' };

  it('says which export it gives', () => {
    expect(loaded("() => import('./page.js')")).toMatchObject({ node: 'page.js#Main' });
    expect(loaded("() => import('./page.js').then((m) => m.Page)")).toEqual(page);
    expect(loaded("() => import('./page.js').then((m) => ({ default: m.Page }))")).toEqual(page);
  });

  it('says nothing when it does more, or when the file has no such export', () => {
    for (const load of [
      "() => import('./page.js').then((m) => m.Gone)",
      "() => import('./gone.js')",
      "() => { track(); return import('./page.js'); }",
      "() => import('./page.js').then((m) => wrap(m.Page))",
      '() => 1',
    ]) {
      expect(loaded(load)).toBeUndefined();
    }
  });
});

describe('require used in place', () => {
  it('is what the file exports: a value, or a function that can be called', () => {
    const { calls, edges } = analyze({
      'value.js': `const value = create(); module.exports = value;`,
      'setup.js': `module.exports = (app) => { app.run(); };`,
      'a.js': `use(require('./value')); require('./setup')(use);`,
    });
    const use = calls.find((site) => site.callee === 'use');
    expect(use?.args[0]).toMatchObject({ kind: 'binding', init: { kind: 'call' } });
    expect(edges).toContainEqual(
      expect.objectContaining({
        from: 'a.js#<module>',
        to: 'setup.js#module.exports',
        kind: 'call',
      }),
    );
  });

  it('is the package itself when a package is called', () => {
    const { calls } = analyze({ 'a.js': `const app = require('express')();` });
    expect(calls.map((site) => site.target)).toContain('pkg:express#default');
  });
});

describe('functions that run or come back in place', () => {
  it('links a function called where it is written to the code around it', () => {
    const { edges } = analyze({
      'a.js':
        'export function page() { return (() => part())(); }\nfunction part() {}\n(async function () { page(); })();\n',
    });
    const calls = edges.filter((edge) => edge.kind === 'call');
    expect(calls.map((edge) => `${edge.from} ${edge.to} ${edge.confidence}`).sort()).toEqual([
      'a.js#<module> a.js#iife$0 certain',
      'a.js#iife$0 a.js#page certain',
      'a.js#page a.js#page.iife$0 certain',
      'a.js#page.iife$0 a.js#part certain',
    ]);
  });

  it('says which function an inline one gives back', () => {
    const [value] = used({ 'a.js': 'use(() => { open(); return () => close(); });' });
    expect(value).toMatchObject({ kind: 'function', returns: 'a.js#use()$0.fn$0' });
    const [plain] = used({ 'a.js': 'use(() => 1);' });
    expect(plain).toEqual({ kind: 'function', node: 'a.js#use()$0' });
  });
});
