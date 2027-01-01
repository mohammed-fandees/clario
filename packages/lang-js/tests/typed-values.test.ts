import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const analyze = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-js-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return analyzeProject({ root, files: Object.keys(files) });
};

const ENGINE = {
  'src/engine.ts':
    'export class Engine {\n  run() {}\n  stop() {}\n}\nexport function make() {\n  return { tick() {} };\n}\nexport function save() {}\n',
};

/** What the code in `src/use.tsx` calls inside the project, without what it calls in itself. */
const callsOf = (code: string, file = 'src/use.tsx') =>
  analyze({ ...ENGINE, [file]: code })
    .edges.filter((edge) => edge.from.startsWith(file) && edge.to.startsWith('src/engine.ts'))
    .filter((edge) => edge.kind !== 'passes')
    .map((edge) => `${edge.to.slice(edge.to.indexOf('#') + 1)} ${edge.confidence}`);

const TYPED = "import { Engine, type make } from './engine';\n";

describe('calls on values out of a built-in type', () => {
  it.each([
    [
      'a map',
      'const all = new Map<string, Engine>();\nexport const go = () => all.get("a")?.run();',
    ],
    ['a list, by index', 'export const go = (all: Engine[]) => all[0].run();'],
    [
      'a list, in a loop',
      'export function go(all: Engine[]) {\n  for (const one of all) one.run();\n}',
    ],
    [
      'a list, in a callback',
      'export const go = (all: Engine[]) => all.forEach((one) => one.run());',
    ],
    ['a list, found', 'export const go = (all: Engine[]) => all.find(Boolean)!.run();'],
    ['a set, spread', 'export const go = (all: Set<Engine>) => [...all].map((one) => one.run());'],
    [
      'a record',
      'export const go = (all: Record<string, Engine>) => Object.values(all).map((one) => one.run());',
    ],
    [
      'a promise',
      'declare const load: () => Promise<Engine>;\nexport const go = async () => (await load()).run();',
    ],
    [
      'a promise, in then',
      'declare const load: () => Promise<Engine>;\nexport const go = () => load().then((one) => one.run());',
    ],
  ])('%s', (_name, code) => {
    expect(callsOf(TYPED + code)).toEqual(['Engine.run certain']);
  });

  it('a type made from a function: ReturnType<typeof make>', () => {
    expect(
      callsOf(`${TYPED}export const go = (api: ReturnType<typeof make>) => api.tick();`),
    ).toEqual(['make.tick certain']);
  });

  it('says nothing about built-in methods themselves', () => {
    const { edges } = analyze({
      'src/a.ts':
        'export function go(list: string[]) {\n  return list.map((item) => item.trim()).join(JSON.stringify(list));\n}\n',
    });
    expect(edges.map((edge) => `${edge.kind} ${edge.to}`).sort()).toEqual([
      'invokes src/a.ts#go.list.map()$0',
      'passes src/a.ts#go.list.map()$0',
    ]);
  });
});

describe('calls on an imported file', () => {
  it.each([
    [
      'kept whole',
      "export async function go() {\n  const m = await import('./engine');\n  m.save();\n}",
    ],
    [
      'taken apart',
      "export async function go() {\n  const { save } = await import('./engine');\n  save();\n}",
    ],
    ['in place', "export const go = async () => (await import('./engine')).save();"],
    ['in then', "export const go = () => import('./engine').then((m) => m.save());"],
    [
      'in then, taken apart',
      "export const go = () => import('./engine').then(({ save }) => save());",
    ],
  ])('%s', (_name, code) => {
    for (const file of ['src/use.ts', 'src/use.js']) {
      expect(callsOf(code, file)).toEqual([expect.stringMatching(/^save (certain|likely)$/)]);
    }
  });
});

describe('a function called in another way', () => {
  const of = (code: string) => {
    const { edges } = analyze({ 'src/a.ts': `function f(a?: unknown) {}\n${code}` });
    return edges
      .filter((edge) => edge.to === 'src/a.ts#f' && edge.kind !== 'passes')
      .map(({ kind, confidence, args }) => ({ kind, confidence, ...(args ? { args } : {}) }));
  };

  it.each([
    ['call', 'f.call(null, 1)', [{ expr: '1', param: 'a' }]],
    ['call, with only its this', 'f.call(null)', undefined],
    ['apply', 'f.apply(null, [1])', undefined],
    ['bind, and called at once', 'f.bind(null)(1)', [{ expr: '1', param: 'a' }]],
    ['a template', 'f`x`', undefined],
  ])('%s', (_name, code, args) => {
    expect(of(`export const go = () => ${code};`)).toEqual([
      { kind: 'call', confidence: 'certain', ...(args ? { args } : {}) },
    ]);
  });

  it('is not run by a method that is only named like these', () => {
    expect(
      of('const phone = { call: (g: unknown) => g };\nexport const go = () => phone.call(1);'),
    ).toEqual([]);
  });
});

describe('calls on what a ref holds', () => {
  it.each([
    ['by its type', 'const engine = useRef<Engine | null>(null);', 'engine.current?.run();'],
    ['by what it starts with', 'const engine = useRef(new Engine());', 'engine.current.run();'],
    ['through React', 'const engine = React.useRef<Engine>(null!);', 'engine.current.run();'],
  ])('%s', (_name, ref, call) => {
    const from = "import React, { useRef } from 'react';\nimport { Engine } from './engine';\n";
    expect(
      callsOf(`${from}export function Page() {\n  ${ref}\n  ${call}\n  return null;\n}`),
    ).toEqual(['Engine.run certain']);
  });

  it('follows state, whatever it starts as', () => {
    const code = `import { useState } from 'react';
import type { Engine } from './engine';
export function Page() {
  const [engine] = useState<Engine | null>(null);
  engine?.run();
  return null;
}`;
    expect(callsOf(code)).toEqual(['Engine.run certain']);
  });

  it('follows a context to the type it was made for', () => {
    const code = `import { createContext, useContext } from 'react';
import type { Engine } from './engine';
const Running = createContext<Engine | null>(null);
export function Page() {
  useContext(Running)?.run();
  return null;
}`;
    expect(callsOf(code)).toEqual(['Engine.run certain']);
  });

  it('leaves the exports of a file that passes React on as they were', () => {
    const { modules } = analyze({ 'src/a.ts': "export * from 'react';\nexport const own = 1;\n" });
    expect(modules[0]?.exports).toEqual(['own']);
  });
});
