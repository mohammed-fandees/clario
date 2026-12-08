import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CallSite } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const listSources = (root: string, dir = root): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(root, full);
    return SOURCE_FILE.test(entry.name) ? [relative(root, full).split('\\').join('/')] : [];
  });

const callsOf = (name: string): CallSite[] => {
  const root = join(fixtures, name);
  return analyzeProject({ root, files: listSources(root) }).calls;
};

const site = (calls: CallSite[], module: string, callee: string): CallSite => {
  const found = calls.filter((call) => call.module === module && call.callee === callee);
  if (found.length !== 1) {
    throw new Error(
      `expected one ${callee} in ${module}, found ${found.length}: ${calls
        .map((c) => `${c.module} ${c.callee}`)
        .join(', ')}`,
    );
  }
  return found[0] as CallSite;
};

describe('call-site facts', () => {
  const express = callsOf('detect-express');

  it('records the receiver as the variable it is stored in, with what created it', () => {
    const route = site(express, 'src/routes/users.js', 'users.get');
    expect(route).toMatchObject({
      owner: 'src/routes/users.js#<module>',
      method: 'get',
      at: [5, 0],
      receiver: {
        kind: 'binding',
        binding: 'src/routes/users.js#users@3:13',
        init: {
          kind: 'call',
          site: { callee: 'express.Router', method: 'Router', target: 'pkg:express#Router' },
        },
      },
      args: [
        { kind: 'string', value: '/' },
        { kind: 'function', node: 'src/routes/users.js#listUsers' },
      ],
    });
  });

  it('identifies a variable the same way when it is imported elsewhere', () => {
    const mount = site(express, 'src/routes/api.js', 'api.use');
    expect(mount.args).toEqual([
      { kind: 'string', value: '/users/' },
      expect.objectContaining({ kind: 'binding', binding: 'src/routes/users.js#users@3:13' }),
    ]);
    const app = site(express, 'src/app.js', 'app.get');
    expect(app.receiver).toMatchObject({
      binding: 'src/app.js#app@5:13',
      init: { kind: 'call', site: { target: 'pkg:express#default' } },
    });
  });

  it('records inline callbacks as functions and calls on calls as chains', () => {
    const post = site(express, 'src/app.js', 'app.route().post');
    expect(post.receiver).toMatchObject({
      kind: 'call',
      site: { callee: 'app.route', method: 'route', args: [{ kind: 'string', value: '/login' }] },
    });
    expect(post.args).toEqual([
      { kind: 'function', node: 'src/middleware.js#requireAuth' },
      { kind: 'function', node: 'src/app.js#login' },
    ]);
    expect(site(express, 'src/app.js', 'app.get').args[1]).toEqual({
      kind: 'function',
      node: "src/app.js#app.get('/health')$0",
    });
  });

  it('records a call passed as an argument as that call', () => {
    const uses = express.filter(
      (call) => call.module === 'src/app.js' && call.callee === 'app.use',
    );
    expect(uses.map((use) => use.args.map((arg) => arg.kind))).toEqual([
      ['call'],
      ['string', 'binding'],
    ]);
    expect(uses[0]?.args[0]).toMatchObject({
      kind: 'call',
      site: { callee: 'express.json', target: 'pkg:express#json' },
    });
  });

  const commander = callsOf('detect-commander');

  it('records package exports used directly, through a chain', () => {
    const action = commander.find(
      (call) =>
        call.callee === 'program.command().description().action' && call.module === 'src/cli.js',
    );
    expect(action?.receiver).toMatchObject({
      kind: 'call',
      site: {
        method: 'description',
        receiver: {
          kind: 'call',
          site: {
            method: 'command',
            args: [{ kind: 'string', value: 'add <title>' }],
            receiver: { kind: 'package', target: 'pkg:commander#program' },
          },
        },
      },
    });
  });

  it('records `new` from a package as the creating call', () => {
    const reset = site(commander, 'src/admin.js', 'admin.command().action');
    expect(reset.receiver).toMatchObject({
      site: {
        receiver: {
          kind: 'binding',
          init: { kind: 'call', site: { callee: 'new Command', target: 'pkg:commander#Command' } },
        },
      },
    });
  });

  it('falls back to source text for values it cannot name', () => {
    const run = site(callsOf('detect-bin'), 'bin/todo.js', 'run');
    expect(run.args).toEqual([{ kind: 'unknown', text: 'process.argv' }]);
    expect(run.target).toBe('src/run.js#run');
  });
});
