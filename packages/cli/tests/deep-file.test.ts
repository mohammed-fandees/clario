import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const NORMAL = "export function greet(name) {\n  return 'hi ' + name;\n}\n";
const importer = "import { greet } from './normal.js';\nexport const hello = () => greet('a');\n";

const chain = (operands: number) =>
  `export const total = ${Array(operands).fill('1').join('+')};\n`;
const parens = (levels: number) =>
  `export const x = ${'('.repeat(levels)}1${')'.repeat(levels)};\n`;
const arrows = (levels: number) => `export const f = ${'() => '.repeat(levels)}1;\n`;
const methods = (links: number) => `export const y = o${'.a()'.repeat(links)};\n`;

async function scan(files: Record<string, string>) {
  const dir = writeProject(files);
  const result = await clario(['scan'], { cwd: dir });
  return { dir, result };
}

const mapOf = (dir: string) => {
  const parsed = parseCgraph(JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8')));
  if (!parsed.ok) throw new Error('map is not valid');
  return parsed.document;
};

describe('clario scan with a deeply nested file', () => {
  const shapes = {
    'a long operator chain': chain(1500),
    'nested parentheses': parens(1000),
    'nested arrow functions': arrows(1000),
    'a long method chain': methods(1000),
  };

  for (const [shape, source] of Object.entries(shapes)) {
    it(`skips ${shape}, names the file, and maps the rest`, async () => {
      const { dir, result } = await scan({
        'src/normal.js': NORMAL,
        'src/importer.js': importer,
        'src/generated.js': source,
      });

      expect(result.code).toBe(0);
      expect(result.stderr).toContain('src/generated.js');
      expect(result.stderr).toContain('too deeply nested');
      expect(result.stderr).not.toContain('src/normal.js');

      const document = mapOf(dir);
      expect(document.modules.map((module) => module.id)).toEqual([
        'src/importer.js',
        'src/normal.js',
      ]);
      expect(document.nodes.map((node) => node.id)).toContain('src/normal.js#greet');
      expect(document.nodes.map((node) => node.id)).toContain('src/importer.js#hello');
    });
  }

  it('keeps a file whose imports point at the skipped file', async () => {
    const { dir, result } = await scan({
      'src/normal.js': `import { total } from './generated.js';\n${NORMAL}export const sum = () => total;\n`,
      'src/generated.js': chain(1500),
    });

    expect(result.code).toBe(0);
    expect(result.stderr).toContain('src/generated.js');
    const ids = mapOf(dir).nodes.map((node) => node.id);
    expect(ids).toContain('src/normal.js#greet');
    expect(ids).toContain('src/normal.js#sum');
  });

  it('does not report or skip ordinary nesting', async () => {
    const { dir, result } = await scan({
      'src/normal.js': NORMAL,
      'src/nested.js': parens(100),
    });

    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(mapOf(dir).modules.map((module) => module.id)).toEqual([
      'src/nested.js',
      'src/normal.js',
    ]);
  });
});
