import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const analyze = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-js-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return analyzeProject({ root, files: Object.keys(files) });
};

describe('programs', () => {
  it.each([
    ['a shebang', '#!/usr/bin/env node\nrun();\nfunction run() {}\n', true],
    ['require.main === module', 'if (require.main === module) run();\nfunction run() {}\n', true],
    ['module == require.main', 'if (module == require.main) run();\nfunction run() {}\n', true],
    ['import.meta.main', 'if (import.meta.main) run();\nfunction run() {}\n', true],
    [
      'argv[1] === import.meta.url',
      'if (process.argv[1] === import.meta.url) run();\nfunction run() {}\n',
      true,
    ],
    ['a plain call', 'run();\nfunction run() {}\n', false],
    [
      'a comparison that is not a main check',
      'if (require.cache === module) run();\nfunction run() {}\n',
      false,
    ],
    [
      'an unrelated import.meta use',
      'if (import.meta.url === other) run();\nfunction run() {}\nconst other = 1;\n',
      false,
    ],
  ])('%s', (_name, source, expected) => {
    expect(analyze({ 'src/a.mjs': source }).programs).toEqual(expected ? ['src/a.mjs'] : []);
  });
});

describe('files that do something when they are loaded', () => {
  const FN = 'function run() {}\n';
  it.each([
    ['a call', `run();\n${FN}`, true],
    ['an awaited call', `await run();\n${FN}`, true],
    ['a call whose promise is dropped', `void run();\n${FN}`, true],
    ['a function called on the spot', '(async () => {})();\n', true],
    ['a call with a handler for its failure', `run().catch(() => {});\n${FN}`, true],
    ['a call inside a condition', `if (globalThis.x) { run(); }\n${FN}`, true],
    ['a call inside try', `try { run(); } catch {}\n${FN}`, true],
    ['what a call gives, as the default export', 'export default serve(() => {});\n', true],
    ['a server object as the default export', 'const app = make();\nexport default app;\n', true],
    ['an exit code from a call', `process.exitCode = await run();\n${FN}`, true],
    ['handlers as the default export', 'export default { fetch: () => run() };\n', true],
    ['a method as the default export', 'export default { fetch() {} } satisfies X;\n', true],
    ['plain settings as the default export', "export default { mode: 'dark' };\n", false],
    ['constants, even made by calls', 'export const Tabs = forwardRef(() => null);\n', false],
    ['a name given to a component', "const A = make();\nA.displayName = 'A';\n", false],
    ['a call only inside a function', 'export function run() { other(); }\n', false],
    ['a function as the default export', 'export default function run() { other(); }\n', false],
    ['a component by name as the default export', `export default run;\n${FN}`, false],
  ])('%s', (_name, source, expected) => {
    expect(analyze({ 'src/a.mjs': source }).active).toEqual(expected ? ['src/a.mjs'] : []);
  });
});

describe('calls in a forEach over a literal list', () => {
  const methods = (source: string) =>
    analyze({ 'src/a.js': source })
      .calls.filter((call) => call.callee.startsWith('app.'))
      .map((call) => call.callee)
      .sort();
  const HEAD = 'const app = { get() {}, post() {} };\nfunction h() {}\n';

  it('reads the call once per row, with the row values in place of the parameters', () => {
    expect(
      methods(`${HEAD}[['get', h], ['post', h]].forEach(([m, fn]) => app[m]('/x', fn));\n`),
    ).toEqual(['app.get', 'app.post']);
  });

  it('follows a variable, object rows and renamed fields', () => {
    expect(
      methods(
        `${HEAD}const rows = [{ verb: 'get', fn: h }, { verb: 'post', fn: h }];\nrows.forEach(({ verb: m, fn }) => { app[m]('/x', fn); });\n`,
      ),
    ).toEqual(['app.get', 'app.post']);
  });

  it('reads a quoted key', () => {
    expect(methods(`${HEAD}[{ 'm': 'get' }].forEach(({ m }) => app[m]('/x', h));\n`)).toEqual([
      'app.get',
    ]);
  });

  it.each([
    [
      'a list that is not literal',
      'const rows = make();\nrows.forEach(([m]) => app[m]("/x", h));\nfunction make() { return []; }\n',
    ],
    [
      'a callback that is not a function expression',
      'const run = ([m]) => app[m]("/x", h);\n[["get"]].forEach(run);\n',
    ],
    ['a callback without a pattern', '[["get"]].forEach((row) => app[row[0]]("/x", h));\n'],
    ['rows that are not arrays', '["get"].forEach(([m]) => app[m]("/x", h));\n'],
    ['a different method than forEach', '[["get"]].map(([m]) => app[m]("/x", h));\n'],
  ])('adds nothing for %s', (_name, body) => {
    expect(methods(HEAD + body)).toEqual([]);
  });
});
