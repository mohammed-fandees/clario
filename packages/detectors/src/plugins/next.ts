import type { DetectedEntry, DetectInput, Graph, Plugin } from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import { joinPath } from '../facts/paths.ts';

const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
/** Run for a page before it does, in the pages folder. */
const DATA = ['getInitialProps', 'getServerSideProps', 'getStaticProps', 'getStaticPaths'];
/** Exported beside a page and run for it. */
const BESIDE = ['generateMetadata', 'generateStaticParams', 'generateViewport'];
/** The app or pages folder, right in a package or in its `src`, and the file below it. */
const ROUTED = /^((?:.*\/)?)(?:src\/)?(app|pages)\/(?:(.*)\/)?([^/]+)\.[cm]?[jt]sx?$/;
const MIDDLEWARE = /^((?:.*\/)?)(?:src\/)?(middleware|proxy)\.[cm]?[jt]s$/;

interface RoutedFile {
  module: string;
  /** The package the file belongs to, by where its app or pages folder is. */
  root: string;
  folder: 'app' | 'pages';
  /** Folders below it, outermost first. */
  parts: string[];
  /** The file's name without extension. */
  name: string;
}

/**
 * Next.js: where a file is says when it runs. Pages, route handlers, layouts and what stands in for
 * a page, from the app and the pages folder, and the middleware.
 */
export const next: Plugin = {
  id: 'next',
  packages: ['next'],
  detect({ graph, exported = {} }) {
    const find = finder(graph, exported);
    const users = graph.modules
      .filter((module) => module.imports.some((item) => item.from === 'pkg:next'))
      .map((module) => module.id);
    const usesNext = (root: string): boolean => users.some((id) => id.startsWith(root));

    const files = graph.modules.flatMap((module): RoutedFile[] => {
      const [, root, folder, inside, name] = ROUTED.exec(module.id) ?? [];
      if (root === undefined || name === undefined || !usesNext(root)) return [];
      const parts = inside?.split('/') ?? [];
      return [{ module: module.id, root, folder: folder as RoutedFile['folder'], parts, name }];
    });
    const layouts = new Map(
      files.flatMap((file) => {
        const isLayout = file.folder === 'app' ? file.name === 'layout' : isTop(file, '_app');
        const node = isLayout ? find.main(file.module) : undefined;
        return node === undefined ? [] : [[placeOf(file, file.parts), node] as const];
      }),
    );

    const entries: DetectedEntry[] = [];
    const add = (
      node: string | undefined,
      name: string,
      trigger: Omit<DetectedEntry['trigger'], 'detector'>,
      more: { before?: string[]; also?: string[] } = {},
    ): void => {
      if (node === undefined) return;
      const before = (more.before ?? []).filter((id) => id !== node);
      const also = (more.also ?? []).filter((id) => id !== node);
      entries.push({
        node,
        name,
        trigger: { ...trigger, detector: 'next' },
        ...(before.length > 0 ? { before } : {}),
        ...(also.length > 0 ? { also } : {}),
      });
    };

    for (const file of files) {
      const { module, parts, name } = file;
      const main = find.main(module);
      if (file.folder === 'pages') {
        if (name.startsWith('_')) continue;
        const path = addressOf(name === 'index' ? parts : [...parts, name]);
        if (parts[0] === 'api') add(main, `ALL ${path}`, { kind: 'http', method: 'ALL', path });
        else {
          const app = layouts.get(placeOf(file, []));
          add(
            main,
            path,
            { kind: 'ui', path },
            {
              before: [...find.named(module, DATA), ...(app ? [app] : [])],
            },
          );
        }
        continue;
      }
      const path = addressOf(parts);
      const at = path === '/' ? '' : ` ${path}`;
      if (name === 'page') {
        const around = [...parts.keys(), parts.length].flatMap(
          (depth) => layouts.get(placeOf(file, parts.slice(0, depth))) ?? [],
        );
        add(
          main,
          path,
          { kind: 'ui', path },
          {
            before: around,
            also: find.named(module, BESIDE),
          },
        );
      } else if (name === 'route') {
        for (const method of HTTP_METHODS) {
          const [node] = find.named(module, [method]);
          add(node, `${method} ${path}`, { kind: 'http', method, path });
        }
      } else if (name === 'error' || name === 'global-error') {
        add(main, `on error${at}`, { kind: 'event', event: 'error', path });
      } else if (name === 'not-found') add(main, `not found${at}`, { kind: 'ui', path });
      else if (name === 'loading') add(main, `loading${at}`, { kind: 'ui', path });
    }
    // A layout is shared by every page in it, so what it draws is an action of its own.
    for (const node of new Set(layouts.values())) {
      add(node, `${symbolOf(node)} · layout`, { kind: 'ui' });
    }
    for (const { id } of graph.modules) {
      const [, root, name] = MIDDLEWARE.exec(id) ?? [];
      if (root === undefined || name === undefined || !usesNext(root)) continue;
      add(find.named(id, [name])[0] ?? find.main(id), 'middleware', {
        kind: 'event',
        event: 'request',
      });
    }
    return entries;
  },
};

const isTop = (file: RoutedFile, name: string): boolean =>
  file.parts.length === 0 && file.name === name;

const placeOf = ({ root, folder }: RoutedFile, parts: readonly string[]): string =>
  JSON.stringify([root, folder, ...parts]);

const symbolOf = (id: string): string => id.slice(id.indexOf('#') + 1);

/**
 * The address of a folder: `[id]` is `:id` and `[...slug]` is `:slug*`. Groups `(shop)` and slots
 * `@side` are not in it, and `(..)photo` is `photo`, shown in another place.
 */
function addressOf(parts: readonly string[]): string {
  const shown = parts
    .map((part) => part.replace(/^(?:\(\.{1,3}\))+/, ''))
    .filter((part) => !/^(?:\(.*\)|@.*)$/.test(part))
    .map((part) => part.replace(/^\[\[?\.\.\.(.+?)\]\]?$/, ':$1*').replace(/^\[(.+)\]$/, ':$1'));
  return joinPath('', shown.join('/'));
}

/** Looks up the functions of a file by the part they play in it. */
function finder(graph: Graph, exported: NonNullable<DetectInput['exported']>) {
  const modules = new Map(graph.modules.map((module) => [module.id, module]));
  const tops = new Map<string, CgraphNode[]>();
  for (const node of graph.nodes) {
    if (node.span === undefined || node.kind === 'module-init' || symbolOf(node.id).includes('.')) {
      continue;
    }
    tops.set(node.module, [...(tops.get(node.module) ?? []), node]);
  }
  const named = (module: string, names: readonly string[]): string[] =>
    names.flatMap(
      (name) =>
        tops.get(module)?.find((node) => symbolOf(node.id) === name)?.id ??
        exported[module]?.[name] ??
        [],
    );

  /** The default export: by that name, else the exported function that is no helper of the page. */
  const main = (module: string, seen: ReadonlySet<string> = new Set()): string | undefined => {
    const info = modules.get(module);
    if (!info?.exports.includes('default') || seen.has(module)) return undefined;
    const own = (tops.get(module) ?? []).filter(
      (node) => ![...DATA, ...BESIDE].includes(symbolOf(node.id)),
    );
    const isComponent = (node: CgraphNode) => /^[A-Z]/.test(symbolOf(node.id));
    const found =
      own.find((node) => symbolOf(node.id) === 'default') ??
      own.find((node) => node.exported && isComponent(node)) ??
      own.find((node) => node.exported) ??
      own.find(isComponent);
    if (found) return found.id;
    const from = info.imports.find((item) => item.names.includes('default'))?.from;
    return from === undefined ? undefined : main(from, new Set([...seen, module]));
  };
  return { named, main: (module: string) => main(module) };
}
