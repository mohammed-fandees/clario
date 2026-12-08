import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph, type DetectedEntry, type PackageInfo } from '@clario/core';
import { detectEntries } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { describe, expect, it } from 'vitest';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const listSources = (root: string, dir = root): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(root, full);
    const path = relative(root, full).split('\\').join('/');
    return jsAdapter.extensions.some((ext) => path.endsWith(ext)) ? [path] : [];
  });

/** The whole pipeline so far: analyze, assemble, detect. */
const entriesOf = (name: string): DetectedEntry[] => {
  const root = join(fixtures, name);
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageInfo;
  const result = jsAdapter.analyze({ root, files: listSources(root) });
  return detectEntries({ graph: assembleGraph(result), calls: result.calls, packageJson });
};

const summary = (entries: DetectedEntry[]) =>
  entries.map(({ node, name, trigger }) => `${trigger.detector}: ${name} -> ${node}`);

describe('entry points in fixture projects', () => {
  it('express: routes on apps, routers and route(), with use() prefixes', () => {
    expect(summary(entriesOf('detect-express'))).toEqual([
      "express: GET /health -> src/app.js#app.get('/health')$0",
      'express: POST /login -> src/app.js#login',
      'express: GET /api/users -> src/routes/users.js#listUsers',
      "express: DELETE /api/users/:id -> src/routes/users.js#users.delete('/:id')$0",
    ]);
  });

  it('express: the auth fixture starts at its two route handlers', () => {
    expect(summary(entriesOf('express-auth'))).toEqual([
      "express: POST /auth/login -> src/routes/auth.js#router.post('/auth/login')$0",
      "express: POST /auth/logout -> src/routes/auth.js#router.post('/auth/logout')$0",
    ]);
  });

  it('commander: one entry per command, from the imported program or a new Command', () => {
    expect(summary(entriesOf('detect-commander'))).toEqual([
      'commander: clear -> src/cli.js#program.command().action()$0',
      'commander: add -> src/commands.js#add',
      'commander: list -> src/commands.js#list',
      'commander: reset -> src/commands.js#reset',
    ]);
  });

  it('node-bin: each bin starts at the top level of its file', () => {
    expect(summary(entriesOf('detect-bin'))).toEqual([
      'node-bin: todo-admin -> bin/admin.js#<module>',
      'node-bin: todo -> bin/todo.js#<module>',
    ]);
  });

  it('fallback: exported functions nothing else calls', () => {
    expect(summary(entriesOf('detect-fallback'))).toEqual([
      'fallback: Slugger.slug -> src/lib.js#Slugger.slug',
    ]);
  });
});
