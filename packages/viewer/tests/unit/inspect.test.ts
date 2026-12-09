import { describe, expect, it } from 'vitest';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { describeNode } from '../../src/inspector/describe.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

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
    expect(calls.map((call) => [call.name, call.line, call.await])).toEqual([
      ['findByEmail', 10, true],
      ['compare', 11, true],
      ['signToken', 15, false],
    ]);
    expect(calls.map((call) => call.nodeId)).toEqual([
      'src/repo/users.js#findByEmail',
      BCRYPT,
      SIGN_TOKEN,
    ]);
  });

  it('lists who calls it', () => {
    expect(describeOf(SERVICE).callers.map((caller) => caller.name)).toEqual(['POST /auth/login']);
    expect(describeOf(ROUTE).callers).toEqual([]);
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
