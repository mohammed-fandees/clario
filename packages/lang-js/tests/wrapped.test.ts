import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

/** What `src/use.tsx` leads to, as `kind target confidence`. */
const edgesOf = (use: string, files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-js-'));
  const all: Record<string, string> = { ...files, 'src/use.tsx': use };
  for (const [name, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const short = (id: string) => id.slice(id.indexOf('#') + 1);
  return analyzeProject({ root, files: Object.keys(all) })
    .edges.filter((edge) => edge.from.startsWith('src/use.tsx') && !edge.to.startsWith('pkg:'))
    .map((edge) => `${edge.kind} ${short(edge.to)} ${edge.confidence}`);
};

describe('a function a package wraps, used by the name of the result', () => {
  it('is called through that name, also from another file', () => {
    expect(
      edgesOf(
        "import { getUser } from './db';\nexport async function page() { await getUser(1); }\n",
        {
          'src/db.ts':
            "import { cache } from 'react';\nexport const getUser = cache(async (id) => id);\n",
        },
      ),
    ).toEqual(['call getUser likely']);
  });

  it('is rendered through that name, also through a file that only re-exports it', () => {
    const files = {
      'src/ui/button.tsx':
        "import * as React from 'react';\nexport const Button = React.memo(React.forwardRef((props, ref) => <b ref={ref} />));\n",
      'src/ui/index.ts': "export * from './button';\n",
    };
    expect(
      edgesOf("import { Button } from './ui';\nexport const Page = () => <Button />;\n", files),
    ).toEqual(['renders Button certain']);
  });

  it('is not what a call to a made thing runs: a store, a schema, a client', () => {
    expect(
      edgesOf(
        "import { useLive } from './store';\nexport function Page() { return useLive((s) => s.n); }\n",
        {
          'src/store.ts':
            "import { create } from 'zustand';\nexport const useLive = create((set) => ({ n: 1 }));\n",
        },
      ).filter((edge) => edge.includes('useLive ')),
    ).toEqual([]);
  });

  it.each(["import('./page')", "import('./page').then((m) => ({ default: m.Real }))"])(
    'is not the function that only loads a component: %s',
    (load) => {
      expect(
        edgesOf(
          `import { lazy } from 'react';\nconst Page = lazy(() => ${load});\nexport const App = () => <Page />;\n`,
          { 'src/page.tsx': 'export default function Real() { return null; }\n' },
        ).filter((edge) => edge.startsWith('renders')),
      ).toEqual([]);
    },
  );

  it('leaves a wrapper of the project to its own code', () => {
    const edges = edgesOf("import { save } from './save';\nexport function go() { save(); }\n", {
      'src/save.ts':
        "import { withLock } from './lock';\nexport const save = withLock(async () => 1);\n",
      'src/lock.ts': 'export const withLock = (run) => async () => run();\n',
    });
    expect(edges).toEqual(['call withLock.fn$0 likely']);
  });
});
