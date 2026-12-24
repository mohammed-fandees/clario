import type { CgraphNode } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { extractModule } from '../src/index.ts';

const extract = (text: string, path = 'src/a.js') => extractModule({ path, text }).nodes;
const ids = (text: string, path = 'src/a.js') =>
  extract(text, path).map((node) => node.id.slice(path.length + 1));
const nodeById = (nodes: CgraphNode[], symbol: string, path = 'src/a.js') =>
  nodes.find((node) => node.id === `${path}#${symbol}`);

const src = (lines: string[]) => lines.join('\n');

describe('extractModule — declarations', () => {
  it('extracts a function declaration with its exact span and params', () => {
    const nodes = extract(src(['function login(email, password) {', '  return 1;', '}']));
    expect(nodes).toEqual([
      {
        id: 'src/a.js#login',
        kind: 'function',
        name: 'login',
        module: 'src/a.js',
        span: [1, 0, 3, 1],
        params: ['email', 'password'],
      },
    ]);
  });

  it('names arrow and function expressions after the variable they are assigned to', () => {
    const nodes = extract(
      src(['export const login = async (email) => {}', 'const logout = function inner() {};']),
    );
    expect(nodes).toEqual([
      {
        id: 'src/a.js#login',
        kind: 'function',
        name: 'login',
        module: 'src/a.js',
        span: [1, 21, 1, 40],
        async: true,
        exported: true,
        params: ['email'],
      },
      {
        id: 'src/a.js#logout',
        kind: 'function',
        name: 'logout',
        module: 'src/a.js',
        span: [2, 15, 2, 34],
        params: [],
      },
    ]);
  });

  it('marks generators and async generators', () => {
    const nodes = extract(src(['function* ids() {}', 'async function* stream() {}']));
    expect(nodeById(nodes, 'ids')).toMatchObject({ generator: true });
    expect(nodeById(nodes, 'stream')).toMatchObject({ generator: true, async: true });
  });

  it('records params as written, without types or default values', () => {
    const nodes = extract(
      src(['function f({ email, password }, [a, b], x: number = 1, ...rest: string[]) {}']),
      'src/a.ts',
    );
    expect(nodes[0]?.params).toEqual(['{ email, password }', '[a, b]', 'x', '...rest']);
  });
});

describe('extractModule — classes', () => {
  const classSource = src([
    'export class AuthService {',
    '  constructor(repo) {}',
    '  async login(email) {}',
    '  static create() {}',
    '  get user() {}',
    '  set user(value) {}',
    '  #hash(password) {}',
    '  handle = (req) => {};',
    '  count = 0;',
    '}',
  ]);

  it('gives each member a stable id, with accessors and statics prefixed', () => {
    expect(ids(classSource)).toEqual([
      'AuthService.#hash',
      'AuthService.constructor',
      'AuthService.get:user',
      'AuthService.handle',
      'AuthService.login',
      'AuthService.set:user',
      'AuthService.static:create',
    ]);
  });

  it('sets kind, modifiers and the exported flag from the class', () => {
    const nodes = extract(classSource);
    expect(nodeById(nodes, 'AuthService.constructor')).toMatchObject({
      kind: 'constructor',
      name: 'constructor',
      exported: true,
    });
    expect(nodeById(nodes, 'AuthService.login')).toMatchObject({ kind: 'method', async: true });
    expect(nodeById(nodes, 'AuthService.static:create')).toMatchObject({
      name: 'create',
      modifiers: ['static'],
    });
    expect(nodeById(nodes, 'AuthService.get:user')).toMatchObject({ modifiers: ['get'] });
    expect(nodeById(nodes, 'AuthService.#hash')).toMatchObject({
      name: '#hash',
      modifiers: ['private'],
    });
    expect(nodeById(nodes, 'AuthService.handle')).toMatchObject({ kind: 'method' });
  });

  it('names class expressions after their variable', () => {
    expect(ids('const Repo = class { find() {} };')).toEqual(['Repo.find']);
  });

  it('treats prototype assignments as methods of the class', () => {
    const nodes = extract('Auth.prototype.login = function (email) {};');
    expect(nodes.map((node) => [node.id, node.kind])).toEqual([['src/a.js#Auth.login', 'method']]);
  });

  it('skips bodiless TypeScript members and overload signatures', () => {
    const text = src([
      'abstract class Base { abstract run(): void; go() {} }',
      'declare function external(): void;',
      'function over(a: string): void;',
      'function over(a: number): void;',
      'function over(a: any) {}',
      'interface Shape { area(): number }',
    ]);
    expect(ids(text, 'src/a.ts')).toEqual(['Base.go', 'over']);
  });
});

describe('extractModule — object literals', () => {
  it('extracts methods and function-valued properties, including nested objects', () => {
    const nodes = extract(
      'const api = { login() {}, logout: async () => {}, nested: { ping() {} }, value: 1 };',
    );
    expect(nodes.map((node) => [node.id, node.kind])).toEqual([
      ['src/a.js#api.login', 'method'],
      ['src/a.js#api.logout', 'method'],
      ['src/a.js#api.nested.ping', 'method'],
    ]);
  });
});

describe('extractModule — default exports', () => {
  it('uses "default" for anonymous default exports', () => {
    expect(extract('export default function () {}')[0]).toMatchObject({
      id: 'src/a.js#default',
      kind: 'function',
      exported: true,
    });
    expect(extract('export default async () => {}')[0]).toMatchObject({
      id: 'src/a.js#default',
      async: true,
      exported: true,
    });
  });

  it('keeps the local name of a named default export', () => {
    expect(ids('export default function start() {}')).toEqual(['start']);
  });

  it('extracts methods of a default-exported object', () => {
    expect(ids('export default { start() {}, stop() {} };')).toEqual([
      'default.start',
      'default.stop',
    ]);
  });

  it('marks names exported through an export list', () => {
    const nodes = extract(src(['function a() {}', 'function b() {}', 'export { a, b as c };']));
    expect(nodes.map((node) => node.exported)).toEqual([true, true]);
  });
});

describe('extractModule — callbacks', () => {
  it('names inline callbacks by callee, first string argument and callback index', () => {
    const text = src([
      "router.post('/auth/login', auth, async (req, res) => {});",
      "router.get('/me', (req, res) => {}, function after() {});",
      'app.use((req, res, next) => next());',
    ]);
    const nodes = extract(text);
    expect(nodes.map((node) => [node.id, node.kind, node.name])).toEqual([
      ['src/a.js#app.use()$0', 'callback', 'app.use()$0'],
      ["src/a.js#router.get('/me')$0", 'callback', "router.get('/me')$0"],
      ["src/a.js#router.get('/me')$1", 'callback', 'after'],
      ["src/a.js#router.post('/auth/login')$0", 'callback', "router.post('/auth/login')$0"],
    ]);
    expect(nodeById(nodes, "router.post('/auth/login')$0")).toMatchObject({
      async: true,
      span: [1, 33, 1, 55],
    });
  });

  it('keeps ids unique when the same call appears twice', () => {
    expect(ids(src(["app.get('/x', () => {});", "app.get('/x', () => {});"]))).toEqual([
      "app.get('/x')$0",
      "app.get('/x')$0~2",
    ]);
  });

  it('scopes nested functions and callbacks under their enclosing function', () => {
    const text = src([
      'function setup(app) {',
      '  function helper() {}',
      '  app.listen(3000, () => {});',
      '  return () => {};',
      '}',
    ]);
    expect(ids(text)).toEqual(['setup', 'setup.app.listen()$0', 'setup.fn$0', 'setup.helper']);
  });

  it('names immediately invoked functions in order', () => {
    expect(ids(src(['(function () {})();', '(async () => {})();']))).toEqual(['iife$0', 'iife$1']);
  });

  it('names functions inside an object passed to a call after that call', () => {
    expect(ids('export default defineConfig({ setup() {} });')).toEqual(['defineConfig().setup']);
  });
});

describe('extractModule — edge cases', () => {
  it('handles anonymous default classes and `export default name`', () => {
    expect(extract('export default class { run() {} }')[0]).toMatchObject({
      id: 'src/a.js#default.run',
      exported: true,
    });
    expect(extract(src(['function start() {}', 'export default start;']))[0]).toMatchObject({
      exported: true,
    });
  });

  it('does not mark a local function exported because of a re-export with the same name', () => {
    const nodes = extract(src(["export { helper } from './helper.js';", 'function helper() {}']));
    expect(nodes[0]).not.toHaveProperty('exported');
  });

  it('ignores declarations without a function value', () => {
    expect(ids(src(['let pending;', 'var ready = true;', 'config.retries = 3;']))).toEqual([]);
  });

  it('names classes passed to a call like callbacks, and returned classes like anonymous functions', () => {
    expect(ids('register(class { run() {} });')).toEqual(['register()$0.run']);
    expect(ids('function make() { return class { run() {} }; }')).toEqual([
      'make',
      'make.class$0.run',
    ]);
  });

  it('keeps one node for overloaded constructors', () => {
    expect(ids('class A { constructor(a: string); constructor(a: any) {} }', 'src/a.ts')).toEqual([
      'A.constructor',
    ]);
  });

  it('extracts object accessors', () => {
    const nodes = extract('const box = { get size() { return 1; }, set size(v) {} };');
    expect(nodes.map((node) => [node.id, node.modifiers])).toEqual([
      ['src/a.js#box.get:size', ['get']],
      ['src/a.js#box.set:size', ['set']],
    ]);
  });

  it('handles `new` with and without arguments', () => {
    expect(ids(src(['new Worker;', 'new Promise((resolve) => resolve());']))).toEqual([
      'new Promise()$0',
    ]);
  });

  it('visits the arguments of an immediately invoked function', () => {
    expect(ids('(function (x) { return () => x; })(run(() => {}));')).toEqual([
      'iife$0',
      'iife$0.fn$0',
      'run()$0',
    ]);
  });

  it('names functions assigned to plain or element targets', () => {
    expect(ids(src(['onReady = () => {};', "handlers['x'] = () => {};"]))).toEqual([
      'fn$0',
      'onReady',
    ]);
  });

  it('uses string, numeric and computed member names as written', () => {
    expect(ids("class C { 'kebab-name'() {} [Symbol.iterator]() {} 42() {} }")).toEqual([
      'C.42',
      'C.[Symbol.iterator]',
      'C.kebab-name',
    ]);
  });

  it('shortens very long parameter labels', () => {
    const [param] = extract('function f({ alpha, beta, gamma, delta, epsilon, zeta }) {}')[0]
      ?.params ?? [''];
    expect(param).toHaveLength(40);
    expect(param?.startsWith('{ alpha, beta')).toBe(true);
    expect(param?.endsWith('…')).toBe(true);
  });

  it('looks inside destructured declarations and class static blocks', () => {
    expect(ids('const { a, b } = load(() => {});')).toEqual(['load()$0']);
    expect(ids('class C { static { init(() => {}); } }')).toEqual(['C.init()$0']);
  });

  it('drops the TypeScript `this` parameter', () => {
    expect(extract('function f(this: Window, a: number) {}', 'src/a.ts')[0]?.params).toEqual(['a']);
  });

  it('labels callbacks passed to super calls and default parameter values', () => {
    expect(ids('class B extends A { run() { super.run(() => {}); } }')).toEqual([
      'B.run',
      'B.run.super.run()$0',
    ]);
    expect(ids('function f(cb = () => {}) {}')).toEqual(['f', 'f.fn$0']);
  });
});

describe('extractModule — files', () => {
  it('parses JSX and TSX', () => {
    const jsx = 'export function App() { return <button onClick={() => go()}>Go</button>; }';
    expect(ids(jsx, 'src/App.jsx')).toEqual(['App', 'App.fn$0']);
    expect(ids(jsx.replace('App()', 'App(): JSX.Element'), 'src/App.tsx')).toEqual([
      'App',
      'App.fn$0',
    ]);
  });

  it('keeps extracting the valid parts of a file with a syntax error', () => {
    expect(ids(src(['function ok() {}', 'function broken( {']))).toContain('ok');
  });

  it('rejects files it cannot parse as JavaScript or TypeScript', () => {
    expect(() => extractModule({ path: 'src/a.py', text: '' })).toThrow(
      'Unsupported file type: src/a.py',
    );
  });

  it('returns nodes sorted by id so output is deterministic', () => {
    const text = src(['function b() {}', 'function a() {}', 'function c() {}']);
    expect(ids(text)).toEqual(['a', 'b', 'c']);
  });
});

describe('extractModule — a function given to a wrapper', () => {
  const HEAD = "import React, { memo } from 'react';\nimport { wrap } from './wrap';\n";
  const named = (line: string) => ids(HEAD + line);

  it.each([
    ['const requireUser = wrap(async (c, next) => {});', ['requireUser']],
    ['const Card = React.memo((props) => {});', ['Card']],
    ['const Card = memo(React.forwardRef((props, ref) => {}));', ['Card']],
    ["const save = wrap(() => {}, ['a']);", ['save']],
    ['const save = wrap(function inner() {});', ['save']],
    ['const requireRole = (role) => wrap(() => role);', ['requireRole', 'requireRole.wrap()$0']],
    ['const routes = { list: wrap(() => {}) };', ['routes.list']],
    ['class Api { list = wrap(() => {}); }', ['Api.list']],
    ['exports.list = wrap(() => {});', ['exports.list']],
  ])('goes by the name of what it is wrapped into: %s', (line, expected) => {
    expect(named(line)).toEqual(expected);
  });

  it.each([
    ['const ids = items.map((item) => item.id);', ['items.map()$0']],
    ['const rows = await wrap(() => {});', ['wrap()$0']],
    ['const timer = setTimeout(() => {}, 5);', ['setTimeout()$0']],
    ['const both = wrap(() => {}, () => {});', ['wrap()$0', 'wrap()$1']],
    ['const off = wrap(target, () => {});', ['wrap()$0']],
    ['const unsubscribe = wrap(() => {});', ['wrap()$0']],
    ['const done = new Promise((resolve) => {});', ['new Promise()$0']],
    ['const [value] = wrap(() => {});', ['wrap()$0']],
    ['export default wrap(() => {});', ['wrap()$0']],
  ])('keeps the name of the call when the result is something else: %s', (line, expected) => {
    expect(named(line)).toEqual(expected);
  });

  it('keeps functions in the options of the wrapper under the same name', () => {
    expect(named('const save = wrap(() => {}, { onError() {} });')).toEqual([
      'save',
      'save.onError',
    ]);
  });

  it('names functions in the options of a call after what the call is kept in', () => {
    expect(named('const remove = wrap({ mutationFn: () => {}, onSuccess() {} });')).toEqual([
      'remove.mutationFn',
      'remove.onSuccess',
    ]);
    expect(named('const make = () => wrap({ run: () => {} });')).toEqual([
      'make',
      'make.wrap().run',
    ]);
    expect(named('const { data } = wrap({ run: () => {} });')).toEqual(['wrap().run']);
  });

  it('does not take an object of the project for a package', () => {
    const line = 'const rows = db.transaction(() => {});';
    expect(ids(`import db from './db';\n${line}`)).toEqual(['db.transaction()$0']);
    expect(ids(`import db from '@/db';\n${line}`)).toEqual(['db.transaction()$0']);
  });

  it('is still a callback, by its new name', () => {
    expect(nodeById(extract(`${HEAD}export const go = wrap(() => {});`), 'go')).toMatchObject({
      kind: 'callback',
      name: 'go',
    });
  });
});
