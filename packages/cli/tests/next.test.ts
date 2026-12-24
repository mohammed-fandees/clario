import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const API = `import 'next';
export function load() { return fetch('/x'); }
export function save() { return fetch('/x', { method: 'POST' }); }
`;
const page = (name: string, extra = '') =>
  `import { load } from '@/lib/api';\n${extra}export default async function ${name}() { return <p>{await load()}</p>; }\n`;
const layout = (name: string) =>
  `export default function ${name}({ children }) { return <div>{children}</div>; }\n`;

/** Each action of the plugin as `name: what runs before it`, by the names of the functions. */
async function actionsOf(files: Record<string, string>): Promise<string[]> {
  const dir = writeProject({
    'package.json': '{"name":"web"}',
    'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
    'src/lib/api.ts': API,
    ...files,
  });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')) as CgraphDocument;
  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  const found = doc.actions.filter((action) => action.trigger.detector === 'next');
  return found.map((action) => {
    const chain = action.steps
      .map((step) => edges.get(step.edge))
      .filter((edge) => edge?.kind === 'next')
      .map((edge) => edge?.from.split('#')[1]);
    return [action.name, ...chain].join(' < ');
  });
}

describe('next: the app folder', () => {
  it('gives each page its address, behind its layouts', async () => {
    expect(
      await actionsOf({
        'src/app/layout.tsx': layout('RootLayout'),
        'src/app/page.tsx': page('Home'),
        'src/app/(shop)/items/[id]/page.tsx': page(
          'Item',
          'export async function generateMetadata() { return load(); }\n',
        ),
        'src/app/dashboard/layout.tsx': layout('DashboardLayout'),
        'src/app/dashboard/@side/stats/page.tsx': page('Stats'),
        'src/app/dashboard/docs/[...slug]/page.tsx': page('Docs'),
      }),
    ).toEqual([
      '/ < RootLayout',
      '/dashboard/docs/:slug* < RootLayout < DashboardLayout',
      '/dashboard/stats < RootLayout < DashboardLayout',
      '/items/:id < RootLayout',
      'DashboardLayout · layout',
      'RootLayout · layout',
    ]);
  });

  it('gives each method of a route file its address, wrapped or not', async () => {
    expect(
      await actionsOf({
        'src/app/api/items/route.ts': `import { load, save } from '@/lib/api';
import { withUser } from '@/lib/user';
export const dynamic = 'force-dynamic';
export async function GET() { return load(); }
export const POST = withUser(async () => save());
`,
        'src/lib/user.ts': 'export const withUser = (run) => async (request) => run(request);\n',
      }),
    ).toEqual(expect.arrayContaining(['GET /api/items', 'POST /api/items']));
  });

  it('names what stands in for a page, and the middleware', async () => {
    expect(
      await actionsOf({
        'src/app/shop/error.tsx': page('Oops'),
        'src/app/global-error.tsx': page('Broken'),
        'src/app/not-found.tsx': page('Lost'),
        'src/app/shop/loading.tsx': page('Wait'),
        'src/middleware.ts':
          "import { load } from '@/lib/api';\nexport async function middleware() { return load(); }\nexport const config = { matcher: ['/shop'] };\n",
      }),
    ).toEqual(['loading /shop', 'middleware', 'not found', 'on error', 'on error /shop']);
  });

  it('finds the page behind a re-export, a wrapper and a name', async () => {
    const actions = await actionsOf({
      'src/app/a/page.tsx': "export { default } from '@/views/a';\n",
      'src/views/a.tsx': page('ViewA'),
      'src/app/b/page.tsx': `import { load } from '@/lib/api';
import { withUser } from '@/lib/user';
function Secret() { return <p>{load()}</p>; }
export default withUser(Secret);
`,
      'src/lib/user.ts': 'export const withUser = (View) => View;\n',
    });
    expect(actions).toEqual(expect.arrayContaining(['/a', '/b']));
  });
});

describe('next: the pages folder', () => {
  it('gives pages and api files their address, behind _app and what loads their data', async () => {
    expect(
      await actionsOf({
        'pages/_app.tsx': layout('App'),
        'pages/_document.tsx': layout('Document'),
        'pages/index.tsx': page('Home'),
        'pages/posts/[id].tsx': page(
          'Post',
          'export async function getServerSideProps() { return load(); }\n',
        ),
        'pages/api/posts.ts':
          "import { load } from '@/lib/api';\nexport default function handler() { return load(); }\n",
      }),
    ).toEqual([
      '/ < App',
      '/posts/:id < getServerSideProps < App',
      'ALL /api/posts',
      'App · layout',
    ]);
  });
});

describe('next: other projects', () => {
  it('leaves a pages folder alone where next is not used, also beside an app that uses it', async () => {
    const actions = await actionsOf({
      'src/lib/api.ts': API.replace("import 'next';\n", ''),
      'apps/site/app/page.tsx': page(
        'Site',
        "import Link from 'next/link';\nexport const L = Link;\n",
      ),
      'apps/admin/src/pages/users.tsx': page('Users'),
    });
    expect(actions).toEqual(['/']);
  });
});
