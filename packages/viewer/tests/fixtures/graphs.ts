import type { CgraphDocument } from '@clario/schema';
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
  edges: ['e:ea52', 'e:ea53', 'e:ea54'],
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
