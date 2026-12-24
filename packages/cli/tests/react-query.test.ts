import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

/** The steps of each action as `from > to`, by the names of the functions. */
async function pathsOf(files: Record<string, string>): Promise<Record<string, string[]>> {
  const dir = writeProject({ 'package.json': '{"name":"web"}', 'src/api.js': API, ...files });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')) as CgraphDocument;
  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  const short = (id = '') => id.slice(id.indexOf('#') + 1);
  return Object.fromEntries(
    doc.actions.map((action) => [
      action.name,
      action.steps
        .map(({ edge }) => edges.get(edge))
        .filter((edge) => !edge?.to.startsWith('pkg:'))
        .map((edge) => `${short(edge?.from)} > ${short(edge?.to)}`),
    ]),
  );
}

const API = `export function create(input) { return fetch('/items', input); }
export function list() { return fetch('/items'); }
export function toast(text) { return text; }
export function track() { return 1; }
`;
const HOOK = `import { useMutation, useQuery } from '@tanstack/react-query';
import { create, list, toast, track } from './api.js';
export function useCreateItem() {
  return useMutation({
    onSuccess: () => toast('saved'),
    mutationFn: (input) => create(input),
    onMutate: () => track(),
  });
}
export const useItems = () => useQuery({ queryKey: ['items'], queryFn: () => list() });
`;
const page = (body: string, imports = "import { useCreateItem, useItems } from './hooks.js';") => `
import { createRoot } from 'react-dom/client';
${imports}
function Page() {
${body}
}
createRoot(document.body).render(<Page />);
`;

describe('react query', () => {
  it('runs a mutation where mutate is called, not where its hook is used', async () => {
    const paths = await pathsOf({
      'src/hooks.js': HOOK,
      'src/page.jsx': page(`  const items = useItems();
  const save = useCreateItem();
  return <button onClick={() => save.mutate({ name: items.data })} />;`),
    });
    expect(paths['Page · click: useCreateItem']).toEqual([
      'Page.fn$0 > useCreateItem.useMutation().onMutate',
      'useCreateItem.useMutation().onMutate > track',
      'Page.fn$0 > useCreateItem.useMutation().mutationFn',
      'useCreateItem.useMutation().mutationFn > create',
      'Page.fn$0 > useCreateItem.useMutation().onSuccess',
      'useCreateItem.useMutation().onSuccess > toast',
    ]);
    const start = paths['App start']?.join('\n');
    expect(start).toContain('Page > useCreateItem');
    expect(start).not.toContain('mutationFn');
    expect(start).toContain('> list');
  });

  it('follows a hook that is given what to run, and one that wraps another', async () => {
    const paths = await pathsOf({
      'src/hooks.js': `import { useMutation } from '@tanstack/react-query';
import { create, toast } from './api.js';
const useSave = (save) => useMutation({ mutationFn: save, onSuccess: () => toast('ok') });
export const useStore = () => useSave(create);
`,
      'src/page.jsx': page(
        `  const store = useStore();
  return <form onSubmit={async () => { await store.mutateAsync(1); }} />;`,
        "import { useStore } from './hooks.js';",
      ),
    });
    const [submit] = Object.entries(paths).filter(([name]) => name.includes('submit'));
    expect(submit?.[1]).toContain('Page.fn$0 > create');
    expect(submit?.[1]).toContain('useSave.useMutation().onSuccess > toast');
  });

  it('names the action after the variable a mutation is kept in', async () => {
    const paths = await pathsOf({
      'src/page.jsx': page(
        `  const removeItem = useMutation({ mutationFn: (id) => create(id) });
  return <button onClick={() => removeItem.mutate(1)} />;`,
        "import { useMutation } from '@tanstack/react-query';\nimport { create } from './api.js';",
      ),
    });
    expect(paths['Page · click: removeItem']).toEqual([
      'Page.fn$0 > Page.removeItem.mutationFn',
      'Page.removeItem.mutationFn > create',
    ]);
  });

  it('keeps the guess for a mutation nobody is seen starting', async () => {
    const paths = await pathsOf({
      'src/hooks.js': HOOK,
      'src/page.jsx': page('  return <Child save={useCreateItem()} />;'),
    });
    expect(paths['App start']?.join('\n')).toContain('mutationFn > create');
  });
});
