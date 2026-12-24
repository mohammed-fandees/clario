import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

/** The functions of the project that `go` in `src/use.tsx` calls, with how sure that is. */
const callsOf = (use: string, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-js-'));
  const all: Record<string, string> = { ...files, 'src/use.tsx': use };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const short = (id: string) => id.slice(id.indexOf('#') + 1);
  return analyzeProject({ root, files: Object.keys(all) })
    .edges.filter((edge) => short(edge.from) === 'go' && edge.kind === 'call')
    .filter((edge) => !edge.to.startsWith('pkg:') && !/#use[A-Z]\w*$/.test(edge.to))
    .map((edge) => `${short(edge.to)} ${edge.confidence}`);
};
const go = (body: string, from = "import { useIt } from './it';") =>
  `${from}\nexport function go() {\n${body}\n}\n`;

describe('functions a hook gives back', () => {
  const useCan = {
    'src/it.ts': `import { useCallback, useState } from 'react';
export function useIt() {
  const [state] = useState({});
  const can = useCallback((what) => state[what], [state]);
  function stop() {}
  return { ...state, can, stop, renamed: can };
}
`,
  };

  it.each([
    ['taken apart', "const { can } = useIt(); can('x');", ['useIt.can likely']],
    ['under another name', "const { can: may } = useIt(); may('x');", ['useIt.can likely']],
    ['on the object', "const it = useIt(); it.can('x');", ['useIt.can likely']],
    [
      'taken apart later',
      'const it = useIt(); const { stop } = it; stop();',
      ['useIt.stop likely'],
    ],
    ['given another name inside', 'const { renamed } = useIt(); renamed();', ['useIt.can likely']],
    ['in place', "useIt().can('x');", ['useIt.can likely']],
    ['that is not there', 'const { other } = useIt(); other();', []],
  ])('%s', (_name, body, expected) => {
    expect(callsOf(go(body), useCan)).toEqual(expected);
  });

  it('through useMemo and through another hook', () => {
    expect(
      callsOf(go('const { save } = useIt(); save();'), {
        'src/it.ts': `import { useMemo } from 'react';
import { useInner } from './inner';
export const useIt = () => useInner();
export const unused = useMemo;
`,
        'src/inner.ts': `import { useMemo } from 'react';
export function useInner() {
  const save = () => 1;
  return useMemo(() => ({ save }), []);
}
`,
      }),
    ).toEqual(['useInner.save likely']);
  });

  it('from a context, by what its provider is given', () => {
    expect(
      callsOf(go('const { logout } = useIt(); logout();'), {
        'src/it.tsx': `import { createContext, useContext, useMemo } from 'react';
const Auth = createContext(null);
export function Provider({ children }) {
  const logout = async () => {};
  const value = useMemo(() => ({ logout }), []);
  return <Auth.Provider value={value}>{children}</Auth.Provider>;
}
export function useIt() {
  const found = useContext(Auth);
  if (!found) throw new Error('no provider');
  return found;
}
`,
      }),
    ).toEqual(['Provider.logout likely']);
  });

  it('from a store, taken apart, on it, and picked by a selector', () => {
    const store = {
      'src/it.ts': `import { create } from 'zustand';
import { persist } from 'zustand/middleware';
export const useIt = create((set, get) => ({ open: false, show: () => set({ open: true }) }));
export const useKept = create()(persist((set) => ({ hide: () => set({}) }), { name: 'x' }));
`,
    };
    expect(callsOf(go('const { show } = useIt(); show();'), store)).toEqual(['useIt.show likely']);
    expect(callsOf(go('const show = useIt((s) => s.show); show();'), store)).toEqual([
      'useIt.show likely',
    ]);
    expect(callsOf(go('useIt.getState().show();'), store)).toEqual(['useIt.show likely']);
    const from = "import { useKept } from './it';";
    expect(callsOf(go('const { hide } = useKept(); hide();', from), store)).toHaveLength(1);
  });

  it('does not take a handle for the function it was given for', () => {
    const files = {
      'src/it.ts':
        'export const watch = (run) => { const id = add(run); return () => drop(id); };\n',
    };
    const from = "import { watch } from './it';\nimport { effect } from 'signals';";
    expect(callsOf(go('const unwatch = watch(() => 1); unwatch();', from), files)).toEqual([
      'watch certain',
      'watch.fn$0 likely',
    ]);
    expect(callsOf(go('const stop = effect(() => 1); stop();', from), files)).toEqual([]);
    expect(callsOf(go('const unsubscribe = effect(() => 1); unsubscribe();', from), files)).toEqual(
      [],
    );
  });

  it('ends on values that lead back to themselves', () => {
    expect(
      callsOf(go('const { a } = useIt(); a();'), {
        'src/it.ts':
          'export function useIt() { return useB(); }\nexport function useB() { return useIt(); }\n',
      }),
    ).toEqual([]);
  });
});
