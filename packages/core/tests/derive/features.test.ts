import { describe, expect, it } from 'vitest';
import { type ActionInfo, groupFeatures } from '../../src/index.ts';

const http = (method: string, path: string, module = 'src/routes/auth.js'): ActionInfo => ({
  id: `act:${method} ${path}`,
  name: `${method} ${path}`,
  trigger: { kind: 'http', detector: 'express', method, path },
  module,
});

const cli = (command: string, module: string): ActionInfo => ({
  id: `act:${command}`,
  name: command,
  trigger: { kind: 'cli', detector: 'commander', command },
  module,
});

const summary = (features: ReturnType<typeof groupFeatures>) =>
  features.map((f) => `${f.id} | ${f.name} | ${f.source} | ${f.actions.join(', ')}`);

describe('groupFeatures: route prefix', () => {
  it('groups routes by their first path segment', () => {
    const features = groupFeatures([
      http('POST', '/auth/login'),
      http('POST', '/auth/logout'),
      http('GET', '/orders/:id', 'src/routes/orders.js'),
    ]);
    expect(summary(features)).toEqual([
      'feat:auth | Auth | route-prefix | act:POST /auth/login, act:POST /auth/logout',
      'feat:orders | Orders | route-prefix | act:GET /orders/:id',
    ]);
  });

  it('looks past an api or version segment', () => {
    const features = groupFeatures([
      http('GET', '/api/users'),
      http('DELETE', '/api/v2/users/:id'),
      http('GET', '/v1/user-profiles'),
    ]);
    expect(summary(features)).toEqual([
      'feat:user-profiles | User profiles | route-prefix | act:GET /v1/user-profiles',
      'feat:users | Users | route-prefix | act:DELETE /api/v2/users/:id, act:GET /api/users',
    ]);
  });

  it('looks past a parameter in front, such as a language or a tenant', () => {
    const at = 'src/app/[locale]/dashboard/page.tsx';
    const features = groupFeatures([
      http('GET', '/:locale/dashboard/bookings', at),
      http('GET', '/:locale/admin', at),
    ]);
    expect(features.map((feature) => feature.id)).toEqual(['feat:admin', 'feat:dashboard']);
  });

  it('never names a feature after a folder that stands for a parameter', () => {
    const inFolder = (command: string, folder: string) =>
      cli(command, `src/app/[locale]/${folder}/view.tsx`);
    const actions = [inFolder('a', 'dashboard'), inFolder('b', 'admin'), cli('c', 'src/lib/db.ts')];
    expect(groupFeatures(actions).map((feature) => feature.id)).toEqual([
      'feat:admin',
      'feat:dashboard',
      'feat:db',
    ]);
  });

  it('falls back to the directory for a route with no usable prefix', () => {
    const features = groupFeatures([
      http('GET', '/', 'src/health/ping.js'),
      http('GET', '/:id', 'src/health/ping.js'),
      http('GET', '/{id}', 'src/health/ping.js'),
    ]);
    expect(summary(features)).toEqual([
      'feat:ping | Ping | directory | act:GET /, act:GET /:id, act:GET /{id}',
    ]);
  });
});

describe('groupFeatures: directory', () => {
  it('groups non-route actions by the directory that tells them apart', () => {
    const features = groupFeatures([
      cli('charge', 'src/billing/charge.js'),
      cli('refund', 'src/billing/refund.js'),
      cli('invite', 'src/users/invite.js'),
    ]);
    expect(summary(features)).toEqual([
      'feat:billing | Billing | directory | act:charge, act:refund',
      'feat:users | Users | directory | act:invite',
    ]);
  });

  it('skips generic folder names, and uses the file name when no folder is left', () => {
    const features = groupFeatures([
      cli('add', 'src/commands.js'),
      cli('list', 'src/commands.js'),
      cli('sync', 'src/cli.js'),
      cli('seed', 'src/routes/seed.js'),
    ]);
    expect(summary(features)).toEqual([
      'feat:cli | Cli | directory | act:sync',
      'feat:commands | Commands | directory | act:add, act:list',
      'feat:seed | Seed | directory | act:seed',
    ]);
  });

  it('names a feature "other" when the file name has no letters or digits to make an id from', () => {
    expect(summary(groupFeatures([cli('run', 'src/ملف.js')]))).toEqual([
      'feat:other | Other | directory | act:run',
    ]);
  });

  it('skips src when it is not shared by every entry', () => {
    const features = groupFeatures([cli('a', 'src/a.js'), cli('b', 'tools/b.js')]);
    expect(features.map((f) => f.id)).toEqual(['feat:a', 'feat:tools']);
  });

  it('takes the name that follows a folder made to hold features, wherever it is', () => {
    const features = groupFeatures([
      cli('a', 'apps/business/src/features/queueManagement/components/row.tsx'),
      cli('b', 'apps/consumer/src/features/queueManagement/hooks/use-row.ts'),
      cli('c', 'apps/business/src/features/PrintLayouts/index.ts'),
      cli('d', 'api/src/modules/users/service.ts'),
      cli('e', 'apps/business/src/features/index.ts'),
    ]);
    expect(summary(features)).toEqual([
      'feat:business | Business | directory | act:e',
      'feat:print-layouts | Print layouts | directory | act:c',
      'feat:queue-management | Queue management | directory | act:a, act:b',
      'feat:users | Users | directory | act:d',
    ]);
  });

  it('puts what a page file does with the page', () => {
    const page = 'apps/web/src/pages/list.tsx';
    const features = groupFeatures([
      http('GET', '/orders/:id', page),
      cli('save', page),
      cli('other', 'apps/web/src/pages/lost.tsx'),
      http('GET', '/', 'apps/web/src/pages/home.tsx'),
      cli('greet', 'apps/web/src/pages/home.tsx'),
    ]);
    expect(summary(features)).toEqual([
      'feat:home | Home | directory | act:GET /, act:greet',
      'feat:lost | Lost | directory | act:other',
      'feat:orders | Orders | route-prefix | act:GET /orders/:id, act:save',
    ]);
  });

  it('looks past monorepo container folders to the package name', () => {
    const features = groupFeatures([
      cli('build', 'packages/compiler/src/build.ts'),
      cli('serve', 'apps/web/src/server.ts'),
      cli('format', 'libs/text/format.ts'),
    ]);
    expect(features.map((f) => f.id)).toEqual(['feat:compiler', 'feat:text', 'feat:web']);
  });

  it('puts a lone action at the project root under its file name', () => {
    expect(summary(groupFeatures([cli('run', 'index.js')]))).toEqual([
      'feat:index | Index | directory | act:run',
    ]);
  });

  it('merges a route prefix and a directory that name the same feature, route prefix winning', () => {
    const features = groupFeatures([
      cli('charge', 'src/billing/charge.js'),
      cli('invite', 'src/users/invite.js'),
      http('GET', '/billing/invoices', 'src/routes/invoices.js'),
    ]);
    expect(summary(features)).toEqual([
      'feat:billing | Billing | route-prefix | act:GET /billing/invoices, act:charge',
      'feat:users | Users | directory | act:invite',
    ]);
  });
});

describe('groupFeatures: config rules', () => {
  const actions = [
    http('POST', '/auth/login'),
    http('POST', '/auth/logout'),
    http('GET', '/orders/:id', 'src/routes/orders.js'),
    cli('seed', 'scripts/seed.js'),
  ];

  it('wins over the inferred grouping, matching action names with *', () => {
    const features = groupFeatures(actions, [{ name: 'Sessions', actions: ['POST /auth/*'] }]);
    expect(summary(features)).toEqual([
      'feat:orders | Orders | route-prefix | act:GET /orders/:id',
      'feat:scripts | Scripts | directory | act:seed',
      'feat:sessions | Sessions | config | act:POST /auth/login, act:POST /auth/logout',
    ]);
  });

  it('matches the entry file too', () => {
    const features = groupFeatures(actions, [{ name: 'Tooling', files: ['scripts/*'] }]);
    expect(features.find((f) => f.id === 'feat:tooling')?.actions).toEqual(['act:seed']);
  });

  it('gives the first matching rule the action', () => {
    const features = groupFeatures(actions, [
      { name: 'Login only', actions: ['POST /auth/login'] },
      { name: 'Everything auth', actions: ['* /auth/*'] },
    ]);
    expect(summary(features).slice(0, 2)).toEqual([
      'feat:everything-auth | Everything auth | config | act:POST /auth/logout',
      'feat:login-only | Login only | config | act:POST /auth/login',
    ]);
  });

  it('matches a pattern with many stars against a long route in linear time', () => {
    const route = http('GET', `/${'a'.repeat(400)}`);
    const started = performance.now();
    const features = groupFeatures([route], [{ name: 'X', actions: ['*a*a*a*a*a*a*a*a*a*b'] }]);
    expect(performance.now() - started).toBeLessThan(500);
    expect(features[0]?.source).toBe('route-prefix');
  });

  it('lets * match any run of characters, line breaks included', () => {
    const features = groupFeatures(
      [cli('first\nsecond', 'src/x.js')],
      [{ name: 'Multi', actions: ['first*second'] }],
    );
    expect(features[0]?.source).toBe('config');
  });

  it('matches stars at the start, middle and end exactly like a wildcard', () => {
    const names = ['abc', 'xabc', 'abcx', 'axc', 'ac', 'a', 'abcc'];
    const hits = (pattern: string) =>
      groupFeatures(
        names.map((name) => cli(name, 'src/x.js')),
        [{ name: 'M', actions: [pattern] }],
      )
        .filter((f) => f.source === 'config')
        .flatMap((f) => f.actions.map((id) => id.slice(4)))
        .sort();
    expect(hits('a*c')).toEqual(['abc', 'abcc', 'ac', 'axc']);
    expect(hits('*abc')).toEqual(['abc', 'xabc']);
    expect(hits('abc*')).toEqual(['abc', 'abcc', 'abcx']);
    expect(hits('*')).toEqual([...names].sort());
    expect(hits('a**c')).toEqual(['abc', 'abcc', 'ac', 'axc']);
    expect(hits('abc')).toEqual(['abc']);
    expect(hits('a*b*c')).toEqual(['abc', 'abcc']);
    expect(hits('a*bc*c')).toEqual(['abcc']);
  });

  it('treats other regex characters in a pattern as plain text', () => {
    const features = groupFeatures(
      [cli('a.b', 'src/x.js'), cli('axb', 'src/x.js')],
      [{ name: 'Dotted', actions: ['a.b'] }],
    );
    expect(features.find((f) => f.id === 'feat:dotted')?.actions).toEqual(['act:a.b']);
  });

  it('leaves a rule with no patterns matching nothing', () => {
    expect(summary(groupFeatures([cli('run', 'index.js')], [{ name: 'Empty' }]))).toEqual([
      'feat:index | Index | directory | act:run',
    ]);
  });

  it('sets the icon from the rule that made the feature', () => {
    const features = groupFeatures(actions, [
      { name: 'Sessions', actions: ['POST /auth/*'], icon: 'lock' },
    ]);
    expect(features.find((f) => f.id === 'feat:sessions')?.icon).toBe('lock');
    expect(features.find((f) => f.id === 'feat:orders')).not.toHaveProperty('icon');
  });

  it('gives an inferred feature the icon of a same-named rule with no patterns', () => {
    const features = groupFeatures(actions, [{ name: 'Auth', icon: 'lock' }]);
    expect(features.find((f) => f.id === 'feat:auth')).toMatchObject({
      name: 'Auth',
      source: 'route-prefix',
      icon: 'lock',
    });
  });

  it('refuses a feature name with nothing to make an id from', () => {
    expect(() => groupFeatures(actions, [{ name: '!!!', actions: ['*'] }])).toThrow(
      'Feature name "!!!" has no letters or digits',
    );
  });
});
