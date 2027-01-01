import type { CallSite, DetectedEntry, DetectInput, Plugin, ValueRef } from '@clario/core';
import { componentOf, propsOf } from '../facts/components.ts';
import { joinPath } from '../facts/paths.ts';
import { creatingCall, settle } from '../facts/values.ts';

const PACKAGES = ['react-router', 'react-router-dom'];
/** These take a list of route objects. */
const ROUTERS = new Set(
  PACKAGES.flatMap((name) =>
    ['createBrowserRouter', 'createHashRouter', 'createMemoryRouter', 'useRoutes'].map(
      (router) => `pkg:${name}#${router}`,
    ),
  ),
);
/** These hold `<Route>` elements. */
const HOLDERS = new Set(PACKAGES.flatMap((name) => [`pkg:${name}#Routes`, `pkg:${name}#Switch`]));
const FROM_ELEMENTS = new Set(
  PACKAGES.flatMap((name) => [
    `pkg:${name}#createRoutesFromElements`,
    `pkg:${name}#createRoutesFromChildren`,
  ]),
);
/** Routes nest a few levels deep; anything past this leads back to itself. */
const MAX_DEPTH = 12;

/** Where a route sits: the path above it, and the components drawn around it. */
interface Around {
  path: string;
  components: readonly string[];
}

/**
 * React Router: a page per route, from route objects and `<Route>` elements. Layouts and guards
 * around a page run before it, as middleware does: `<Guard><Page /></Guard>` is `Guard`, then `Page`.
 */
export const reactRouter: Plugin = {
  id: 'react-router',
  packages: PACKAGES,
  detect({ calls, exported = {} }) {
    const drawnBy = (route: Readonly<Record<string, ValueRef>>) => componentsOf(route, exported);
    const entries: DetectedEntry[] = [];
    const seen = new Set<string>();
    const layouts = new Set<string>();

    const visit = (route: Readonly<Record<string, ValueRef>>, around: Around, depth: number) => {
      const own = settle(route.path);
      const written = own?.kind === 'string' ? own.value : own && `\${${textOf(own)}}`;
      const path = written === undefined ? around.path : joinPath(around.path, written);
      const components = [...around.components, ...drawnBy(route)];
      const children = route.children ? listOf(route.children) : [];
      if (children.length > 0 && depth < MAX_DEPTH) {
        for (const id of drawnBy(route)) layouts.add(id);
        for (const child of children) visit(child, { path, components }, depth + 1);
        return;
      }
      const page = drawnBy(route).at(-1);
      if (page === undefined) return;
      const before = [...new Set(components)].filter((id) => id !== page);
      const key = JSON.stringify([path, page]);
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({
        node: page,
        name: path,
        trigger: { kind: 'ui', detector: 'react-router', path },
        ...(before.length > 0 ? { before } : {}),
      });
    };

    const top: Around = { path: '/', components: [] };
    for (const site of calls) {
      if (site.target === undefined) continue;
      const routes = ROUTERS.has(site.target)
        ? site.args[0]
        : HOLDERS.has(site.target)
          ? propsOf(site).children
          : undefined;
      if (routes) for (const route of listOf(routes)) visit(route, top, 0);
    }
    // A layout is shared by every page in it, so what it draws is an action of its own.
    for (const node of layouts) {
      const name = `${node.slice(node.indexOf('#') + 1)} · layout`;
      entries.push({ node, name, trigger: { kind: 'ui', detector: 'react-router' } });
    }
    return entries;
  },
};

/** The routes in a value: objects, `<Route>` elements, lists of them and calls that give one. */
function listOf(ref: ValueRef, depth = 0): Readonly<Record<string, ValueRef>>[] {
  const value = settle(ref);
  if (!value || depth > MAX_DEPTH) return [];
  if (value.kind === 'object') return [value.props];
  if (value.kind === 'list') return value.items.flatMap((item) => listOf(item, depth + 1));
  if (value.kind !== 'call') return [];
  const { site } = value;
  if (site.element) return [propsOf(site)];
  if (site.target !== undefined && FROM_ELEMENTS.has(site.target)) {
    return site.args[0] ? listOf(site.args[0], depth + 1) : [];
  }
  return site.result ? listOf(site.result, depth + 1) : [];
}

/** The project components a route draws, from the outside in. */
function componentsOf(
  route: Readonly<Record<string, ValueRef>>,
  exported: NonNullable<DetectInput['exported']>,
): string[] {
  const named = componentOf(route.Component ?? route.component);
  if (named !== undefined) return [named];
  const lazy = settle(route.lazy);
  if (lazy?.kind === 'function') {
    const given = settle(lazy.gives);
    // A whole file is read by the names of a route: what it draws is its export `Component`.
    const loaded =
      (lazy.file === undefined ? undefined : exported[lazy.file]?.Component) ??
      componentOf(given?.kind === 'object' ? given.props.Component : lazy.loads);
    return loaded === undefined ? [] : [loaded];
  }
  return nestedIn(route.element ?? route.render);
}

/** `<Guard><Page /></Guard>` is `Guard`, `Page`: each component, then the last one inside it. */
function nestedIn(ref: ValueRef | undefined): string[] {
  const found: string[] = [];
  let site = elementOf(ref);
  for (let depth = 0; site && depth < MAX_DEPTH; depth++) {
    const isOwn = site.target !== undefined && !/^(?:pkg|unresolved):/.test(site.target);
    const component = isOwn ? site.target : componentOf(site.callable);
    if (component !== undefined) found.push(component);
    const children = settle(propsOf(site).children);
    site = children?.kind === 'list' ? children.items.map(elementOf).findLast(Boolean) : undefined;
  }
  return found;
}

function elementOf(ref: ValueRef | undefined): CallSite | undefined {
  const site = creatingCall(ref);
  return site?.element ? site : undefined;
}

/** A path nobody can tell, by the name it has in the code. */
function textOf(ref: ValueRef): string {
  if (ref.kind === 'unknown') return ref.text;
  return ref.kind === 'package' ? ref.target.slice(ref.target.indexOf('#') + 1) : 'path';
}
