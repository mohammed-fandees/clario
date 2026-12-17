import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const actionsOf = async (source: string): Promise<string[]> => {
  const dir = writeProject({ 'package.json': '{"name":"lib"}', 'src/index.js': source });
  const result = await clario(['scan'], { cwd: dir });
  expect(result.code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
  return doc.actions.map((action: { name: string }) => action.name).sort();
};

describe('a CommonJS library gets an action for each function it exports', () => {
  it('module.exports = { ... }', async () => {
    expect(
      await actionsOf('module.exports = { parse(s) { return s; }, stringify(v) { return v; } };\n'),
    ).toEqual(['parse', 'stringify']);
  });

  it('exports.name = function', async () => {
    expect(
      await actionsOf(
        'exports.parse = function (s) { return s; };\nexports.stringify = (v) => v;\n',
      ),
    ).toEqual(['parse', 'stringify']);
  });

  it('module.exports.name = function', async () => {
    expect(await actionsOf('module.exports.parse = function (s) { return s; };\n')).toEqual([
      'parse',
    ]);
  });

  it('module.exports = function', async () => {
    expect(await actionsOf('module.exports = function (s) { return s; };\n')).toEqual([
      'module.exports',
    ]);
  });

  it('module.exports = { name } with functions declared above', async () => {
    expect(
      await actionsOf(
        'function parse(s) { return s; }\nfunction stringify(v) { return v; }\nfunction hidden() {}\nmodule.exports = { parse, stringify };\n',
      ),
    ).toEqual(['parse', 'stringify']);
  });

  it('module.exports = name', async () => {
    expect(await actionsOf('function parse(s) { return s; }\nmodule.exports = parse;\n')).toEqual([
      'parse',
    ]);
  });

  it('leaves a function the library keeps to itself out', async () => {
    expect(
      await actionsOf('function helper() {}\nexports.run = function () { return helper(); };\n'),
    ).toEqual(['run']);
  });
});
