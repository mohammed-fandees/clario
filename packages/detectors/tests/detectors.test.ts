import type { CallSite, ValueRef } from '@clario/core';
import { describe, expect, it } from 'vitest';
import {
  commander,
  DEFAULT_DETECTORS,
  detectEntries,
  express,
  fallback,
  nodeBin,
  script,
} from '../src/index.ts';
import { binding, call, fn, graphOf, importer, node, str } from './helpers.ts';

const expressApp = binding(
  'src/app.js#app@1:0',
  call({ callee: 'express', target: 'pkg:express#default' }),
);
const usersRouter = binding(
  'src/users.js#users@1:0',
  call({ callee: 'express.Router', method: 'Router', target: 'pkg:express#Router' }),
);
const apiRouter = binding(
  'src/api.js#api@1:0',
  call({ callee: 'Router', target: 'pkg:express#Router' }),
);

describe('express', () => {
  const calls: CallSite[] = [
    call({
      callee: 'app.get',
      method: 'get',
      receiver: expressApp,
      args: [str('/health'), fn('src/app.js#health')],
    }).site,
    call({ callee: 'app.use', method: 'use', receiver: expressApp, args: [str('/api'), apiRouter] })
      .site,
    call({
      callee: 'api.use',
      method: 'use',
      receiver: apiRouter,
      args: [str('/users/'), usersRouter],
    }).site,
    call({
      callee: 'users.get',
      method: 'get',
      receiver: usersRouter,
      args: [str('/'), fn('src/users.js#auth'), fn('src/users.js#list')],
    }).site,
    call({
      callee: 'users.delete',
      method: 'delete',
      receiver: usersRouter,
      args: [str('/:id'), fn('src/users.js#remove')],
    }).site,
    call({
      callee: 'app.route().post',
      method: 'post',
      receiver: call({
        callee: 'app.route',
        method: 'route',
        receiver: expressApp,
        args: [str('/login')],
      }),
      args: [fn('src/app.js#login')],
    }).site,
    call({ callee: 'app.get', method: 'get', receiver: expressApp, args: [str('env')] }).site,
    call({
      callee: 'cache.get',
      method: 'get',
      receiver: binding('src/app.js#cache@2:0'),
      args: [str('/x'), fn('src/app.js#x')],
    }).site,
  ];
  const entries = express.detect({ graph: graphOf([]), calls, found: [] });

  it('finds routes on apps and routers, with the handler as the last function argument', () => {
    expect(entries).toEqual([
      {
        node: 'src/app.js#health',
        name: 'GET /health',
        trigger: { kind: 'http', detector: 'express', method: 'GET', path: '/health' },
      },
      {
        node: 'src/users.js#list',
        name: 'GET /api/users',
        trigger: { kind: 'http', detector: 'express', method: 'GET', path: '/api/users' },
        before: ['src/users.js#auth'],
      },
      {
        node: 'src/users.js#remove',
        name: 'DELETE /api/users/:id',
        trigger: { kind: 'http', detector: 'express', method: 'DELETE', path: '/api/users/:id' },
      },
      {
        node: 'src/app.js#login',
        name: 'POST /login',
        trigger: { kind: 'http', detector: 'express', method: 'POST', path: '/login' },
      },
    ]);
  });

  it('reports a router mounted twice under both prefixes', () => {
    const twice = express.detect({
      graph: graphOf([]),
      calls: [
        ...calls,
        call({
          callee: 'app.use',
          method: 'use',
          receiver: expressApp,
          args: [str('/v2'), usersRouter],
        }).site,
      ],
      found: [],
    });
    expect(twice.filter((e) => e.node === 'src/users.js#list').map((e) => e.name)).toEqual([
      'GET /api/users',
      'GET /v2',
    ]);
  });

  it('applies only to projects that depend on express', () => {
    expect(express.appliesTo({ dependencies: { express: '^5.0.0' } })).toBe(true);
    expect(express.appliesTo({ devDependencies: { express: '^5.0.0' } })).toBe(true);
    expect(express.appliesTo({ dependencies: { koa: '^3.0.0' } })).toBe(false);
    expect(express.appliesTo(undefined)).toBe(false);
  });
});

describe('commander', () => {
  const program: ValueRef = { kind: 'package', target: 'pkg:commander#program' };
  const command = (receiver: ValueRef, name: string) =>
    call({ callee: 'program.command', method: 'command', receiver, args: [str(name)] });
  const action = (receiver: ValueRef, handler: string) =>
    call({ callee: 'program.command().action', method: 'action', receiver, args: [fn(handler)] })
      .site;
  const admin = binding(
    'src/admin.js#admin@1:0',
    call({ callee: 'new Command', target: 'pkg:commander#Command' }),
  );

  it('names each command after the first word of .command(), through any chain', () => {
    const described = call({
      callee: 'x.description',
      method: 'description',
      receiver: command(program, 'add <title>'),
      args: [str('Add')],
    });
    const entries = commander.detect({
      graph: graphOf([]),
      calls: [
        action(described, 'src/commands.js#add'),
        action(command(admin, 'reset'), 'src/commands.js#reset'),
        action(program, 'src/cli.js#root'),
        action(command(binding('src/x.js#other@1:0'), 'nope'), 'src/x.js#nope'),
      ],
      found: [],
    });
    expect(entries).toEqual([
      {
        node: 'src/commands.js#add',
        name: 'add',
        trigger: { kind: 'cli', detector: 'commander', command: 'add' },
      },
      {
        node: 'src/commands.js#reset',
        name: 'reset',
        trigger: { kind: 'cli', detector: 'commander', command: 'reset' },
      },
    ]);
  });

  it('applies only to projects that depend on commander', () => {
    expect(commander.appliesTo({ dependencies: { commander: '^14.0.0' } })).toBe(true);
    expect(commander.appliesTo({})).toBe(false);
  });
});

describe('node-bin: a bin that only imports', () => {
  const entries = (nodes: ReturnType<typeof node>[], modules: ReturnType<typeof importer>[]) =>
    nodeBin.detect({
      graph: graphOf(nodes, [], modules),
      calls: [],
      packageJson: { bin: { todo: 'bin/todo.js' } },
      found: [],
    });

  it('starts at the top level of the file it imports', () => {
    expect(
      entries(
        [node('src/server.js#<module>', 'module-init')],
        [importer('bin/todo.js', 'src/server.js'), importer('src/server.js')],
      ),
    ).toEqual([
      {
        node: 'src/server.js#<module>',
        name: 'todo',
        trigger: { kind: 'bin', detector: 'node-bin', command: 'todo' },
      },
    ]);
  });

  it('follows imports through files that run nothing themselves', () => {
    expect(
      entries(
        [node('src/server.js#<module>', 'module-init')],
        [
          importer('bin/todo.js', 'src/cli.js'),
          importer('src/cli.js', 'src/server.js'),
          importer('src/server.js'),
        ],
      ).map((entry) => entry.node),
    ).toEqual(['src/server.js#<module>']);
  });

  it('stops on import cycles and finds nothing when no imported file runs code', () => {
    expect(
      entries([], [importer('bin/todo.js', 'src/a.js'), importer('src/a.js', 'bin/todo.js')]),
    ).toEqual([]);
  });
});

describe('node-bin', () => {
  const graph = graphOf([
    node('bin/todo.js#<module>', 'module-init'),
    node('bin/admin.js#<module>', 'module-init'),
  ]);

  it('starts each bin at its file top level, named by the command', () => {
    expect(
      nodeBin.detect({
        graph,
        calls: [],
        packageJson: {
          bin: { todo: './bin/todo.js', 'todo-admin': 'bin/admin.js', gone: './bin/gone.js' },
        },
        found: [],
      }),
    ).toEqual([
      {
        node: 'bin/todo.js#<module>',
        name: 'todo',
        trigger: { kind: 'bin', detector: 'node-bin', command: 'todo' },
      },
      {
        node: 'bin/admin.js#<module>',
        name: 'todo-admin',
        trigger: { kind: 'bin', detector: 'node-bin', command: 'todo-admin' },
      },
    ]);
  });

  it('names a single bin after the package, without its scope', () => {
    expect(
      nodeBin.detect({
        graph,
        calls: [],
        packageJson: { name: '@acme/todo', bin: 'bin/todo.js' },
        found: [],
      }),
    ).toEqual([
      {
        node: 'bin/todo.js#<module>',
        name: 'todo',
        trigger: { kind: 'bin', detector: 'node-bin', command: 'todo' },
      },
    ]);
  });

  it('applies only to packages with a bin', () => {
    expect(nodeBin.appliesTo({ bin: 'x.js' })).toBe(true);
    expect(nodeBin.appliesTo({ name: 'lib' })).toBe(false);
  });
});

describe('fallback', () => {
  const graph = graphOf(
    [
      node('src/lib.js#parse', 'function', true),
      node('src/lib.js#helper', 'function'),
      node('src/lib.js#format', 'function', true),
      node('src/lib.js#Slugger.slug', 'method', true),
      node('src/lib.js#Slugger.constructor', 'constructor', true),
      node('src/lib.js#route', 'function', true),
      node('src/lib.js#loop', 'function', true),
    ],
    [
      { from: 'src/lib.js#format', to: 'src/lib.js#parse', kind: 'call' },
      { from: 'src/lib.js#parse', to: 'src/lib.js#helper', kind: 'call' },
      { from: 'src/lib.js#Slugger.slug', to: 'src/lib.js#format', kind: 'call' },
      { from: 'src/lib.js#loop', to: 'src/lib.js#loop', kind: 'call' },
    ],
  );

  it('treats exported functions and methods nothing else calls as entries', () => {
    const found = [
      {
        node: 'src/lib.js#route',
        name: 'GET /',
        trigger: { kind: 'http' as const, detector: 'express' },
      },
    ];
    expect(fallback.detect({ graph, calls: [], found })).toEqual([
      {
        node: 'src/lib.js#Slugger.slug',
        name: 'Slugger.slug',
        trigger: { kind: 'export', detector: 'fallback' },
      },
      { node: 'src/lib.js#loop', name: 'loop', trigger: { kind: 'export', detector: 'fallback' } },
    ]);
  });

  it('keeps an exported function that top-level code only lists in an options object', () => {
    const listed = graphOf(
      [node('src/a.js#<module>', 'module-init'), node('src/a.js#run', 'function', true)],
      [{ from: 'src/a.js#<module>', to: 'src/a.js#run', kind: 'invokes', confidence: 'guess' }],
    );
    expect(fallback.detect({ graph: listed, calls: [], found: [] }).map((e) => e.name)).toEqual([
      'run',
    ]);
  });

  it('always applies', () => {
    expect(fallback.appliesTo(undefined)).toBe(true);
  });
});

describe('detectEntries', () => {
  it('runs the detectors that apply, in order, and sorts the result by node', () => {
    const graph = graphOf([
      node('bin/todo.js#<module>', 'module-init'),
      node('src/a.js#zeta', 'function', true),
    ]);
    const entries = detectEntries({
      graph,
      calls: [],
      packageJson: { name: 'todo', bin: 'bin/todo.js' },
    });
    expect(entries.map((e) => [e.node, e.trigger.detector])).toEqual([
      ['bin/todo.js#<module>', 'node-bin'],
      ['src/a.js#zeta', 'fallback'],
    ]);
  });

  it('skips detectors that do not apply to the package', () => {
    const always = {
      node: 'src/a.js#x',
      name: 'x',
      trigger: { kind: 'test' as const, detector: 'probe' },
    };
    const graph = graphOf([]);
    const probe = (applies: boolean) => ({
      id: 'probe',
      appliesTo: () => applies,
      detect: () => [always],
    });
    expect(detectEntries({ graph, calls: [] }, [probe(false)])).toEqual([]);
    expect(detectEntries({ graph, calls: [] }, [probe(true)])).toEqual([always]);
  });

  it('uses the default detectors unless given others', () => {
    expect(DEFAULT_DETECTORS.map((d) => d.id)).toEqual([
      'node-bin',
      'express',
      'commander',
      'script',
      'fallback',
    ]);
    const graph = graphOf([node('src/a.js#zeta', 'function', true)]);
    expect(detectEntries({ graph, calls: [] }, [])).toEqual([]);
  });
});

describe('script', () => {
  const graph = graphOf([
    node('scripts/migrate.mjs#<module>', 'module-init'),
    node('scripts/lib.js#<module>', 'module-init'),
    node('bin/tool.js#<module>', 'module-init'),
  ]);

  it('starts each program module at its top level, named after the file', () => {
    expect(
      script.detect({
        graph,
        calls: [],
        programs: ['scripts/migrate.mjs', 'scripts/gone.js'],
        found: [],
      }),
    ).toEqual([
      {
        node: 'scripts/migrate.mjs#<module>',
        name: 'migrate',
        trigger: { kind: 'bin', detector: 'script', command: 'migrate' },
      },
    ]);
  });

  it('leaves out a file an earlier detector already found', () => {
    expect(
      script.detect({
        graph,
        calls: [],
        programs: ['bin/tool.js'],
        found: [
          {
            node: 'bin/tool.js#<module>',
            name: 'tool',
            trigger: { kind: 'bin', detector: 'node-bin', command: 'tool' },
          },
        ],
      }),
    ).toEqual([]);
  });

  it('finds nothing when the adapter reports no programs', () => {
    expect(script.detect({ graph, calls: [], found: [] })).toEqual([]);
  });
});
