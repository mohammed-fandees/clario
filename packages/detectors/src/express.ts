import type { CallSite, DetectedEntry, EntryDetector, ValueRef } from '@clario/core';
import { creatingCall, hasDependency, lastFunction, stringAt } from './values.ts';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all']);
const CREATORS = new Set(['pkg:express#default', 'pkg:express#Router']);

interface Mount {
  parent: string | undefined;
  prefix: string;
}

/** `app.METHOD(path, ...handlers)`, `router.route(path).METHOD(...)`, with `use(prefix, router)` mounts. */
export const express: EntryDetector = {
  id: 'express',
  appliesTo: (packageJson) => hasDependency(packageJson, 'express'),
  detect({ calls }) {
    const mounts = new Map<string, Mount[]>();
    for (const site of calls) {
      const prefix = stringAt(site.args, 0);
      if (site.method !== 'use' || prefix === undefined || !isExpress(site.receiver)) continue;
      for (const arg of site.args.slice(1)) {
        if (arg.kind !== 'binding') continue;
        const list = mounts.get(arg.binding) ?? [];
        list.push({ parent: bindingOf(site.receiver), prefix });
        mounts.set(arg.binding, list);
      }
    }

    const prefixesOf = (binding: string | undefined, seen: Set<string>): string[] => {
      const list = binding === undefined ? undefined : mounts.get(binding);
      if (!list || binding === undefined || seen.has(binding)) return [''];
      const next = new Set(seen).add(binding);
      return list.flatMap((mount) =>
        prefixesOf(mount.parent, next).map((outer) => joinPath(outer, mount.prefix)),
      );
    };

    const entries: DetectedEntry[] = [];
    for (const site of calls) {
      const route = routeOf(site);
      const handler = lastFunction(site.args);
      if (!route || !handler) continue;
      const method = (site.method as string).toUpperCase();
      for (const prefix of prefixesOf(bindingOf(route.app), new Set())) {
        const path = joinPath(prefix, route.path);
        entries.push({
          node: handler,
          name: `${method} ${path}`,
          trigger: { kind: 'http', detector: 'express', method, path },
        });
      }
    }
    return entries;
  },
};

/** The app or router a route hangs off, and its own path. */
function routeOf(site: CallSite): { app: ValueRef | undefined; path: string } | undefined {
  if (!site.method || !HTTP_METHODS.has(site.method)) return undefined;
  const direct = stringAt(site.args, 0);
  if (direct !== undefined && isExpress(site.receiver)) return { app: site.receiver, path: direct };
  const route = site.receiver?.kind === 'call' ? site.receiver.site : undefined;
  const path = route ? stringAt(route.args, 0) : undefined;
  if (route?.method === 'route' && path !== undefined && isExpress(route.receiver)) {
    return { app: route.receiver, path };
  }
  return undefined;
}

function isExpress(ref: ValueRef | undefined): boolean {
  const target = creatingCall(ref)?.target;
  return target !== undefined && CREATORS.has(target);
}

function bindingOf(ref: ValueRef | undefined): string | undefined {
  return ref?.kind === 'binding' ? ref.binding : undefined;
}

function joinPath(prefix: string, path: string): string {
  const parts = [...prefix.split('/'), ...path.split('/')].filter((part) => part.length > 0);
  return `/${parts.join('/')}`;
}
