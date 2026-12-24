import type { CgraphDocument } from '@clario/schema';
import { sha1Hex } from '../../../schema/src/sha1.ts';
import loginText from '../../../schema/tests/fixtures/login.cgraph?raw';

/** The canonical `.cgraph` from @clario/schema, as parsed JSON. */
export const loginGraph = (): CgraphDocument => JSON.parse(loginText) as CgraphDocument;

export const emptyGraph = (): CgraphDocument => ({
  ...loginGraph(),
  stats: { modules: 0, nodes: 0, edges: 0, actions: 0, features: 0 },
  features: [],
  actions: [],
  modules: [],
  nodes: [],
  edges: [],
});

interface ActionSpec {
  feature: string;
  name: string;
  trigger: CgraphDocument['actions'][number]['trigger'];
}

/**
 * The login graph with more features and actions. New actions reuse the login
 * path, so every reference stays valid and only names and triggers differ.
 */
export function multiFeatureGraph(): CgraphDocument {
  const base = loginGraph();
  const template = base.actions[0] as CgraphDocument['actions'][number];

  const specs: Array<{
    id: string;
    name: string;
    icon?: 'lock';
    actions: Record<string, ActionSpec>;
  }> = [
    {
      id: 'feat:auth',
      name: 'Auth',
      icon: 'lock',
      actions: {
        'act:POST /auth/login': {
          feature: 'feat:auth',
          name: 'POST /auth/login',
          trigger: { kind: 'http', detector: 'express', method: 'POST', path: '/auth/login' },
        },
        'act:POST /auth/logout': {
          feature: 'feat:auth',
          name: 'POST /auth/logout',
          trigger: { kind: 'http', detector: 'express', method: 'POST', path: '/auth/logout' },
        },
      },
    },
    {
      id: 'feat:orders',
      name: 'Orders',
      actions: {
        'act:GET /orders': {
          feature: 'feat:orders',
          name: 'GET /orders',
          trigger: { kind: 'http', detector: 'express', method: 'GET', path: '/orders' },
        },
        'act:POST /orders': {
          feature: 'feat:orders',
          name: 'Place an order',
          trigger: { kind: 'http', detector: 'express', method: 'POST', path: '/orders' },
        },
      },
    },
    {
      id: 'feat:jobs',
      name: 'Nightly jobs',
      actions: {
        'act:cron cleanup': {
          feature: 'feat:jobs',
          name: 'cleanup',
          trigger: { kind: 'cron', detector: 'node-cron', schedule: '0 3 * * *' },
        },
      },
    },
  ];

  const features = specs.map(({ id, name, icon, actions }) => ({
    id,
    name,
    source: 'route-prefix' as const,
    actions: Object.keys(actions),
    ...(icon ? { icon } : {}),
  }));
  const actions = specs.flatMap(({ actions: byId }) =>
    Object.entries(byId).map(([id, spec]) => ({ ...template, id, ...spec })),
  );

  return {
    ...base,
    features,
    actions,
    stats: { ...base.stats, features: features.length, actions: actions.length },
  };
}

/** Seven utility functions by seven names, one name defined in two files. */
export function noisyGraph(): CgraphDocument {
  const base = loginGraph();
  const log = base.nodes.find((node) => node.name === 'log');
  if (!log) throw new Error('fixture changed');
  const extra = ['trace', 'debug', 'warn', 'fail', 'wrap', 'clamp'].map((name) => ({
    ...log,
    id: `src/lib/logger.js#${name}`,
    name,
  }));
  const duplicate = { ...log, id: 'src/lib/token.js#log', module: 'src/lib/token.js' };
  const nodes = [...base.nodes, ...extra, duplicate];
  return { ...base, nodes, stats: { ...base.stats, nodes: nodes.length } };
}

import expressAuthText from './express-auth.cgraph?raw';

/** The express-auth example as `clario scan` maps it: two actions, one feature, a utility `log`. */
export const expressAuthGraph = (): CgraphDocument => JSON.parse(expressAuthText) as CgraphDocument;

/** The same example with the logout route's middleware missed, so no action runs `verifyToken`. */
export function unguardedGraph(): CgraphDocument {
  const doc = expressAuthGraph();
  const logout = doc.actions.find((action) => action.id === 'act:POST /auth/logout');
  const next = doc.edges.find((edge) => edge.kind === 'next');
  if (!logout || !next) throw new Error('fixture changed');
  const own = logout.steps.slice(logout.steps.findIndex((step) => step.edge === next.id) + 1);
  const targets = own.flatMap((step) => doc.edges.find((edge) => edge.id === step.edge)?.to ?? []);
  Object.assign(logout, { nodes: [logout.entry, ...targets].sort(), steps: own });
  doc.edges = doc.edges.filter((edge) => edge !== next);
  doc.stats.edges = doc.edges.length;
  return doc;
}

import tokenSource from './express-auth-src/lib-token.txt?raw';
import usersSource from './express-auth-src/repo-users.txt?raw';
import routesSource from './express-auth-src/routes-auth.txt?raw';
import authServiceSource from './express-auth-src/services-auth.txt?raw';

/** The files of the express-auth example by project path, as a host would serve them. */
export const expressAuthSources: Readonly<Record<string, string>> = {
  'src/services/auth.js': authServiceSource,
  'src/routes/auth.js': routesSource,
  'src/lib/token.js': tokenSource,
  'src/repo/users.js': usersSource,
};

export const REPEATED_CALL = {
  action: 'act:POST /auth/login',
  edges: ['e:ea52', 'e:ee6d', 'e:ae0a'],
} as const;

/**
 * The login action where `findByEmail` is called three times, from three lines. In a row by
 * default; with `separated`, the second and third call come after `compare`, so only those two touch.
 */
export function repeatedCallGraph(options: { separated?: boolean } = {}): CgraphDocument {
  const doc = expressAuthGraph();
  const original = doc.edges.find((edge) => edge.id === REPEATED_CALL.edges[0]);
  const action = doc.actions.find((a) => a.id === REPEATED_CALL.action);
  if (!original || !action) throw new Error('fixture changed');
  const copies = [
    { ...original, id: REPEATED_CALL.edges[1], at: [11, 23] as [number, number] },
    { ...original, id: REPEATED_CALL.edges[2], at: [12, 23] as [number, number] },
  ];
  doc.edges.push(...copies);
  doc.stats.edges = doc.edges.length;
  const at = action.steps.findIndex((step) => step.edge === original.id);
  const depth = action.steps[at]?.depth ?? 1;
  action.steps.splice(at + 1, 0, ...copies.map((edge) => ({ edge: edge.id, depth })));
  if (options.separated) {
    const [first, second, third] = action.steps.splice(at, 3);
    const compare = action.steps.findIndex((step) => step.edge === 'e:b7ce');
    if (!first || !second || !third) throw new Error('fixture changed');
    action.steps.splice(compare + 1, 0, second, third);
    action.steps.splice(at, 0, first);
  }
  return doc;
}

export const LONG = {
  action: 'act:main',
  entry: 'src/big.js#main',
  service: (i: number) => `src/big.js#service${i}`,
  helper: (i: number, j: number) => `src/big.js#helper${i}x${j}`,
  /** 5 calls from the entry, 10 from each service, one more from the first helper. */
  steps: 56,
} as const;

/** One action whose path is too long to draw whole: main -> 5 services -> 10 helpers each. */
export function longGraph(): CgraphDocument {
  const base = emptyGraph();
  const { entry, service, helper } = LONG;
  const calls: { from: string; to: string; depth: number }[] = [];
  for (let i = 0; i < 5; i++) {
    calls.push({ from: entry, to: service(i), depth: 1 });
    for (let j = 0; j < 10; j++) {
      calls.push({ from: service(i), to: helper(i, j), depth: 2 });
      if (i === 0 && j === 0) calls.push({ from: helper(0, 0), to: 'src/big.js#deep', depth: 3 });
    }
  }
  const edges = calls.map(({ from, to }, i) => ({
    id: `e:${sha1Hex(`${from}|${to}|call|${i + 1}:0`).slice(0, 10)}`,
    from,
    to,
    kind: 'call' as const,
    at: [i + 1, 0] as [number, number],
    confidence: 'certain' as const,
  }));
  const ids = [entry, ...calls.map((call) => call.to)];
  const nodes = ids.map((id) => ({
    id,
    kind: 'function' as const,
    name: id.slice(id.indexOf('#') + 1),
    module: 'src/big.js',
    span: [1, 0, 99, 0] as [number, number, number, number],
  }));
  return {
    ...base,
    features: [{ id: 'feat:big', name: 'Big', source: 'directory', actions: [LONG.action] }],
    actions: [
      {
        id: LONG.action,
        name: 'main',
        feature: 'feat:big',
        trigger: { kind: 'export', detector: 'fallback' },
        entry,
        nodes: [...ids].sort(),
        steps: calls.map(({ depth }, i) => ({ edge: edges[i]?.id as string, depth })),
      },
    ],
    modules: [
      { id: 'src/big.js', language: 'javascript', hash: 'sha1:0', imports: [], exports: [] },
    ],
    nodes,
    edges,
    stats: { modules: 1, nodes: nodes.length, edges: edges.length, actions: 1, features: 1 },
  };
}

export const VIEWS = {
  home: 'act:/home',
  about: 'act:/about',
  panel: 'view:Panel',
  sheet: 'view:Sheet',
  node: (name: string) => `src/app.jsx#${name}`,
} as const;

/**
 * Two pages that share a view with another inside it: /home -> load, Panel, save; /about -> Panel;
 * Panel -> list, Sheet; Sheet -> submit, and back to Panel.
 */
export function viewsGraph(): CgraphDocument {
  const base = emptyGraph();
  const { node } = VIEWS;
  const links: [from: string, to: string, kind: 'call' | 'renders'][] = [
    ['Home', 'load', 'call'],
    ['Home', 'Panel', 'renders'],
    ['Home', 'save', 'call'],
    ['About', 'Panel', 'renders'],
    ['Panel', 'list', 'call'],
    ['Panel', 'Sheet', 'renders'],
    ['Sheet', 'submit', 'call'],
    ['Sheet', 'Panel', 'renders'],
  ];
  const edges = links.map(([from, to, kind], i) => ({
    id: `e:${sha1Hex(`${node(from)}|${node(to)}|${kind}|${i + 1}:0`).slice(0, 10)}`,
    from: node(from),
    to: node(to),
    kind,
    at: [i + 1, 0] as [number, number],
    confidence: 'certain' as const,
  }));
  const path = (name: string) => {
    const own = edges.filter((edge) => edge.from === node(name));
    return {
      entry: node(name),
      nodes: [...new Set([node(name), ...own.map((edge) => edge.to)])].sort(),
      steps: own.map((edge) => ({ edge: edge.id, depth: 1 })),
    };
  };
  const names = [...new Set(links.flatMap((link) => link.slice(0, 2)))];
  const actions = ['Home', 'About'].map((name) => ({
    id: `act:/${name.toLowerCase()}`,
    name: `/${name.toLowerCase()}`,
    feature: 'feat:pages',
    trigger: { kind: 'ui' as const, detector: 'react-router', path: `/${name.toLowerCase()}` },
    ...path(name),
  }));
  return {
    ...base,
    features: [
      {
        id: 'feat:pages',
        name: 'Pages',
        source: 'directory',
        actions: actions.map(({ id }) => id),
      },
    ],
    actions,
    views: ['Panel', 'Sheet'].map((name) => ({ id: `view:${name}`, name, ...path(name) })),
    modules: [
      { id: 'src/app.jsx', language: 'javascript', hash: 'sha1:0', imports: [], exports: [] },
    ],
    nodes: names.map((name) => ({
      id: node(name),
      kind: 'function' as const,
      name,
      module: 'src/app.jsx',
      span: [1, 0, 99, 0] as [number, number, number, number],
    })),
    edges,
    stats: { modules: 1, nodes: names.length, edges: edges.length, actions: 2, features: 1 },
  };
}

export const WIDE = {
  action: 'act:/wide',
  page: 'src/wide.jsx#Page',
  part: (i: number) => `src/wide.jsx#part${i}`,
  /** 30 calls from the page, and 3 from each of the last five parts. */
  steps: 45,
} as const;

/** A page that calls 30 functions, of which only the last five do more than return. */
export function wideGraph(): CgraphDocument {
  const base = longGraph();
  const { page, part } = WIDE;
  const calls: { from: string; to: string; depth: number }[] = [];
  for (let i = 0; i < 30; i++) {
    calls.push({ from: page, to: part(i), depth: 1 });
    if (i >= 25) {
      for (let j = 0; j < 3; j++) calls.push({ from: part(i), to: `${part(i)}x${j}`, depth: 2 });
    }
  }
  const edges = calls.map(({ from, to }, i) => ({
    id: `e:${sha1Hex(`${from}|${to}|call|${i + 1}:0`).slice(0, 10)}`,
    from,
    to,
    kind: 'call' as const,
    at: [i + 1, 0] as [number, number],
    confidence: 'certain' as const,
  }));
  const ids = [page, ...calls.map((call) => call.to)];
  const [action] = base.actions;
  const [feature] = base.features;
  if (!action || !feature) throw new Error('fixture changed');
  return {
    ...base,
    features: [{ ...feature, actions: [WIDE.action] }],
    actions: [
      {
        ...action,
        id: WIDE.action,
        name: '/wide',
        entry: page,
        nodes: [...ids].sort(),
        steps: calls.map(({ depth }, i) => ({ edge: edges[i]?.id as string, depth })),
      },
    ],
    modules: [
      { id: 'src/wide.jsx', language: 'javascript', hash: 'sha1:0', imports: [], exports: [] },
    ],
    nodes: ids.map((id) => ({
      id,
      kind: 'function' as const,
      name: id.slice(id.indexOf('#') + 1),
      module: 'src/wide.jsx',
      span: [1, 0, 99, 0] as [number, number, number, number],
    })),
    edges,
    stats: { modules: 1, nodes: ids.length, edges: edges.length, actions: 1, features: 1 },
  };
}
