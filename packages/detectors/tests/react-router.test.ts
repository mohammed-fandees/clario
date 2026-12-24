import type { CallSite, ValueRef } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { reactRouter } from '../src/index.ts';
import { binding, call, fn, graphOf, str } from './helpers.ts';

const object = (props: Record<string, ValueRef>): ValueRef => ({ kind: 'object', props });
const list = (...items: ValueRef[]): ValueRef => ({ kind: 'list', items });
const element = (target: string, props: Record<string, ValueRef> = {}, ...children: ValueRef[]) =>
  call({
    callee: '<X>',
    element: true,
    target,
    args: [object(children.length > 0 ? { ...props, children: list(...children) } : props)],
  });
const route = (props: Record<string, ValueRef>, ...children: ValueRef[]) =>
  element('pkg:react-router-dom#Route', props, ...children);
const router = (routes: ValueRef, name = 'createBrowserRouter'): CallSite =>
  call({ callee: name, target: `pkg:react-router#${name}`, args: [routes] }).site;
const pages = (...calls: CallSite[]) =>
  reactRouter
    .detect?.({ graph: graphOf([]), calls, found: [] })
    .map((entry) => [entry.name, ...(entry.before ?? []), entry.node].join(' > '));

describe('react-router', () => {
  it('joins paths down the tree, with an index at the path of its parent', () => {
    const routes = list(
      object({
        path: str('/users'),
        children: list(
          object({ index: { kind: 'unknown', text: 'true' }, element: element('Users') }),
          object({
            path: str(':id'),
            children: list(object({ path: str('edit'), element: element('Edit') })),
          }),
          object({ path: str('*'), Component: fn('Lost') }),
        ),
      }),
    );
    expect(pages(router(routes))).toEqual([
      '/users > Users',
      '/users/:id/edit > Edit',
      '/users/* > Lost',
    ]);
  });

  it('takes the innermost component for the page, and those around it for what runs before', () => {
    const guarded = element(
      'Guard',
      {},
      element('Banner'),
      element('pkg:react#Suspense', {}, element('Page')),
    );
    expect(pages(router(list(object({ path: str('/x'), element: guarded }))))).toEqual([
      '/x > Guard > Page',
    ]);
  });

  it('gives a layout an action of its own, once', () => {
    const page = (path: string, name: string) => route({ path: str(path), element: element(name) });
    const routes = element(
      'pkg:react-router-dom#Routes',
      {},
      route({ element: element('Shell') }, page('/a', 'A'), page('/b', 'B')),
    );
    expect(pages(routes.site)).toEqual([
      '/a > Shell > A',
      '/b > Shell > B',
      'Shell · layout > Shell',
    ]);
  });

  it('reads routes kept in variables, given by functions, made from elements or loaded', () => {
    const more = call({
      callee: 'more',
      target: 'more',
      result: list(object({ path: str('/m'), element: element('More') })),
    });
    const loaded = { kind: 'function', node: 'load', loads: fn('Late') } as const;
    const routes = binding('routes', list(more, object({ path: str('/late'), lazy: loaded })));
    expect(pages(router(routes, 'useRoutes'))).toEqual(['/m > More', '/late > Late']);
    const fromElements = call({
      callee: 'createRoutesFromElements',
      target: 'pkg:react-router-dom#createRoutesFromElements',
      args: [route({ path: str('/e'), element: element('E') })],
    });
    expect(pages(router(fromElements))).toEqual(['/e > E']);
  });

  it('leaves out redirects, and shows a path it cannot tell by its name', () => {
    const path: ValueRef = { kind: 'package', target: 'unresolved:@/paths#HELP_PATH' };
    expect(
      pages(
        router(
          list(
            object({ path: str('/old'), element: element('pkg:react-router-dom#Navigate') }),
            object({ path, element: element('Help') }),
          ),
        ),
      ),
      // biome-ignore lint/suspicious/noTemplateCurlyInString: how an unknown path is written.
    ).toEqual(['/${HELP_PATH} > Help']);
  });

  it('ends on routes that lead back to themselves', () => {
    const routes: ValueRef[] = [];
    routes.push(object({ path: str('a'), children: { kind: 'list', items: routes } }));
    expect(pages(router({ kind: 'list', items: routes }))).toEqual([]);
  });
});
