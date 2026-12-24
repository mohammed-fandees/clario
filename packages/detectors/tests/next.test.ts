import type { Graph } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { next } from '../src/index.ts';
import { graphOf, node } from './helpers.ts';

/** A module that uses next, with these exports and functions; a trailing `*` marks an exported one. */
function project(files: Record<string, { exports?: string[]; own?: string[]; from?: string }>) {
  const modules: Graph['modules'] = Object.entries(files).map(([id, file]) => ({
    id,
    language: 'typescript',
    imports: [
      { from: 'pkg:next', names: ['Link'], kind: 'esm' },
      ...(file.from ? [{ from: file.from, names: ['default'], kind: 'esm' as const }] : []),
    ],
    exports: file.exports ?? ['default'],
  }));
  const nodes = Object.entries(files).flatMap(([id, { own = [] }]) =>
    own.map((name) => node(`${id}#${name.replace('*', '')}`, 'function', name.endsWith('*'))),
  );
  return next.detect?.({ graph: graphOf(nodes, [], modules), calls: [], found: [] }) ?? [];
}
const names = (files: Parameters<typeof project>[0]) =>
  project(files).map((entry) => `${entry.name} -> ${entry.node.split('#')[1]}`);

describe('next', () => {
  it.each([
    ['app/page.tsx', '/'],
    ['src/app/(shop)/cart/page.jsx', '/cart'],
    ['web/src/app/a/@side/b/page.tsx', '/a/b'],
    ['app/feed/(..)photo/[id]/page.tsx', '/feed/photo/:id'],
    ['app/docs/[...slug]/page.tsx', '/docs/:slug*'],
    ['app/docs/[[...slug]]/page.tsx', '/docs/:slug*'],
    ['pages/index.tsx', '/'],
    ['pages/blog/index.js', '/blog'],
    ['src/pages/blog/[id].tsx', '/blog/:id'],
  ])('reads the address of %s', (file, address) => {
    expect(names({ [file]: { own: ['Page*'] } })).toEqual([`${address} -> Page`]);
  });

  it('runs the layouts around a page before it, and keeps what is exported beside it', () => {
    const [page] = project({
      'app/a/page.tsx': { own: ['generateMetadata*', 'Page*', 'helper'] },
      'app/layout.tsx': { own: ['Root*'] },
      'app/a/layout.tsx': { own: ['Inner*'] },
      'app/b/layout.tsx': { own: ['Other*'] },
    });
    expect(page).toEqual({
      node: 'app/a/page.tsx#Page',
      name: '/a',
      trigger: { kind: 'ui', detector: 'next', path: '/a' },
      before: ['app/layout.tsx#Root', 'app/a/layout.tsx#Inner'],
      also: ['app/a/page.tsx#generateMetadata'],
    });
  });

  it('finds the default export: by that name, exported, a component, or in another file', () => {
    expect(
      names({
        'app/a/page.tsx': { own: ['default', 'Other*'] },
        'app/b/page.tsx': { own: ['toText*', 'View*'] },
        'app/c/page.tsx': { own: ['toText', 'View'] },
        'app/d/page.tsx': { from: 'views/d.tsx' },
        'views/d.tsx': { own: ['D*'] },
        'app/e/page.tsx': { from: 'views/e.tsx' },
        'views/e.tsx': { from: 'app/e/page.tsx' },
        'app/f/page.tsx': { exports: [], own: ['F*'] },
      }),
    ).toEqual(['/a -> default', '/b -> View', '/c -> View', '/d -> D']);
  });

  it('knows what is no page', () => {
    expect(
      names({
        'app/a/route.ts': { exports: ['GET', 'PUT', 'config'], own: ['GET*', 'PUT*', 'config'] },
        'app/a/button.tsx': { own: ['Button*'] },
        'pages/_document.tsx': { own: ['Document*'] },
        'pages/api/hook.ts': { own: ['handler*'] },
        'src/proxy.ts': { exports: ['proxy'], own: ['proxy*'] },
      }),
    ).toEqual([
      'GET /a -> GET',
      'PUT /a -> PUT',
      'ALL /api/hook -> handler',
      'middleware -> proxy',
    ]);
  });
});
