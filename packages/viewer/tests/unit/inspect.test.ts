import type { CgraphAction } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { describeCall, describeNode } from '../../src/inspector/describe.ts';
import { expressAuthGraph, REPEATED_CALL, repeatedCallGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const login = index.actionsById.get('act:POST /auth/login');
if (!login) throw new Error('fixture changed');

const ROUTE = "src/routes/auth.js#router.post('/auth/login')$0";
const SERVICE = 'src/services/auth.js#AuthService.login';
const BCRYPT = 'pkg:bcrypt#compare';
const SIGN_TOKEN = 'src/lib/token.js#signToken';

const describeOf = (id: string) => {
  const found = describeNode(index, login, id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
};

describe('describeNode', () => {
  it('is undefined for a node the map does not have', () => {
    expect(describeNode(index, login, 'nope')).toBeUndefined();
  });

  it('titles the entry with its action and a method with its class', () => {
    expect(describeOf(ROUTE).title).toBe('POST /auth/login');
    expect(describeOf(SERVICE).title).toBe('AuthService.login');
    expect(describeOf(SIGN_TOKEN).title).toBe('signToken');
  });

  it('says where the code is, with its first line', () => {
    expect(describeOf(SERVICE).place).toBe('src/services/auth.js:9');
    expect(describeOf(BCRYPT).place).toBe('bcrypt package');
  });

  it('lists what the node is as chips, and how sure the call into it was', () => {
    expect(describeOf(SERVICE).chips).toEqual(['method', 'async', 'exported', 'likely']);
    expect(describeOf(ROUTE).chips).toEqual(['callback', 'async', 'entry']);
  });

  it('matches arguments to parameters by name on the way in', () => {
    const { received } = describeOf(SERVICE);
    expect(received.heading).toBe('Received on this path');
    expect(received.rows).toEqual([
      { label: 'email', value: 'req.body.email' },
      { label: 'password', value: 'req.body.password' },
    ]);
  });

  it('says "from the request" for a parameter nothing passed on this path', () => {
    const { received } = describeOf(ROUTE);
    expect(received.heading).toBe('Parameters');
    expect(received.rows).toEqual([
      { label: 'req', value: null },
      { label: 'res', value: null },
    ]);
  });

  it('numbers arguments for a function that names no parameters', () => {
    const { received } = describeOf(BCRYPT);
    expect(received.rows).toEqual([
      { label: 'arg 1', value: 'password' },
      { label: 'arg 2', value: 'user.passwordHash' },
    ]);
  });

  it('lists the calls it makes on this path, in order, with their lines', () => {
    const { calls } = describeOf(SERVICE);
    expect(calls.map((call) => [call.name, call.lines, call.await])).toEqual([
      ['findByEmail', [10], true],
      ['compare', [11], true],
      ['signToken', [15], false],
    ]);
    expect(calls.map((call) => call.nodeId)).toEqual([
      'src/repo/users.js#findByEmail',
      BCRYPT,
      SIGN_TOKEN,
    ]);
  });

  it('lists who calls it', () => {
    expect(describeOf(SERVICE).callers.map((caller) => caller.name)).toEqual(['POST /auth/login']);
    expect(describeOf(ROUTE).callers.map((caller) => caller.name)).toEqual(['<module>']);
  });

  it('marks the lines of its calls, for the code view', () => {
    expect([...describeOf(SERVICE).callLines]).toEqual([10, 11, 15]);
  });

  it('gives code to read for your own functions and none for a package', () => {
    expect(describeOf(SERVICE).source).toEqual({
      file: 'src/services/auth.js',
      span: [9, 2, 18, 3],
    });
    expect(describeOf(BCRYPT).source).toBeUndefined();
    expect(describeOf(BCRYPT).packageName).toBe('bcrypt');
  });
});

describe('describeNode at a step', () => {
  const FIND = 'src/repo/users.js#findByEmail';
  const doc = repeatedCallGraph({ separated: true });
  const again = doc.edges.find((edge) => edge.id === REPEATED_CALL.edges[1]);
  if (!again) throw new Error('fixture changed');
  again.args = [{ expr: 'backupEmail', param: 'email' }];
  const twice = buildGraphIndex(doc);
  const login = twice.actionsById.get(REPEATED_CALL.action) as CgraphAction;

  it('shows what this call passed, not what the first call to the function did', () => {
    expect(describeNode(twice, login, FIND, again)?.received.rows).toEqual([
      { label: 'email', value: 'backupEmail' },
    ]);
  });

  it('falls back to the first call when the step is on another function', () => {
    const other = twice.edgesById.get('e:b7ce');
    expect(describeNode(twice, login, FIND, other)?.received.rows).toEqual([
      { label: 'email', value: 'email' },
    ]);
  });
});

describe('where an entry gets its parameters from', () => {
  const missing = (kind: CgraphAction['trigger']['kind']) => {
    const doc = expressAuthGraph();
    const action = doc.actions.find((a) => a.id === REPEATED_CALL.action) as CgraphAction;
    action.trigger = { kind, detector: 'test' };
    return describeNode(buildGraphIndex(doc), action, action.entry)?.received.missing;
  };

  it('only says request for an HTTP route', () => {
    expect(missing('http')).toBe('from the request');
    expect(missing('cli')).toBe('from the command line');
    expect(missing('event')).toBe('from the event');
    expect(missing('export')).toBe('from its caller');
  });

  it('says a parameter was not passed when a call on the path leaves it out', () => {
    const doc = expressAuthGraph();
    const action = doc.actions.find((a) => a.id === REPEATED_CALL.action) as CgraphAction;
    const details = describeNode(buildGraphIndex(doc), action, 'src/repo/users.js#findByEmail');
    expect(details?.received.missing).toBe('not passed');
  });
});

it('does not say a callback parameter was not passed: whoever runs it sets it', () => {
  const doc = expressAuthGraph();
  const action = doc.actions.find((a) => a.id === REPEATED_CALL.action) as CgraphAction;
  const edge = doc.edges.find((e) => e.id === REPEATED_CALL.edges[0]);
  if (!edge) throw new Error('fixture changed');
  edge.kind = 'invokes';
  delete edge.args;
  const details = describeNode(buildGraphIndex(doc), action, 'src/repo/users.js#findByEmail');
  expect(details?.received.missing).toBe('set by the code that runs it');
});

describe('repeated calls in a list', () => {
  it('are one entry with every line', () => {
    const repeated = buildGraphIndex(repeatedCallGraph({ separated: true }));
    const login = repeated.actionsById.get(REPEATED_CALL.action) as CgraphAction;
    const calls = describeNode(repeated, login, SERVICE)?.calls ?? [];
    expect(calls.map((call) => [call.name, call.lines])).toEqual([
      ['findByEmail', [10, 11, 12]],
      ['compare', [11]],
      ['signToken', [15]],
    ]);
  });
});

describe('describeCall', () => {
  const edge = { id: 'e:1', from: 'a', to: SIGN_TOKEN, confidence: 'certain' } as const;

  it('lists what a call passes, and says when it passes nothing', () => {
    const args = [{ expr: 'a.b', param: 'x' }, { expr: '2' }];
    expect(describeCall({ ...edge, kind: 'call', args })).toEqual({ args: 'a.b, 2' });
    expect(describeCall({ ...edge, kind: 'call' })).toEqual({ note: 'no arguments' });
  });

  it('does not claim a callback got no arguments: nobody can see what it is given', () => {
    expect(describeCall({ ...edge, kind: 'invokes' })).toEqual({ note: 'run as a callback' });
    expect(describeCall({ ...edge, kind: 'invokes', via: 'onClick' })).toEqual({
      note: 'run by onClick',
    });
    expect(describeCall({ ...edge, kind: 'then' })).toEqual({
      note: 'run when the promise settles',
    });
    expect(describeCall({ ...edge, kind: 'event', via: 'signup' })).toEqual({
      note: 'run on the signup event',
    });
  });

  it('says plainly when the target is unknown', () => {
    expect(describeCall({ ...edge, kind: 'dynamic' })).toEqual({
      note: "can't tell what this runs",
    });
  });
});

describe('a component on a path', () => {
  const doc = expressAuthGraph();
  const edge = doc.edges.find((item) => item.to === 'src/repo/users.js#findByEmail');
  if (!edge) throw new Error('fixture changed');
  Object.assign(edge, { kind: 'renders', args: [{ expr: 'save', param: 'onSave' }] });

  it('shows its props by name', () => {
    expect(describeCall(edge)).toEqual({ args: 'onSave=save' });
    const index = buildGraphIndex(doc);
    const action = index.actionsById.get('act:POST /auth/login');
    if (!action) throw new Error('fixture changed');
    expect(describeNode(index, action, edge.to)?.received.rows).toEqual([
      { label: 'onSave', value: 'save' },
    ]);
  });
});
