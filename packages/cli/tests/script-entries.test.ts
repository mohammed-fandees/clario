import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

const actionsOf = async (file: string, source: string) => {
  const dir = writeProject({ 'package.json': '{"name":"tools"}', [file]: source });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
  return doc.actions as { name: string; trigger: { kind: string; command?: string } }[];
};

const BODY = 'function main() { return 1; }\n';

describe('a file that is a program gets an action named after the file', () => {
  it.each([
    ['a shebang', 'scripts/migrate.js', `#!/usr/bin/env node\n${BODY}main();\n`],
    [
      'require.main === module',
      'scripts/migrate.js',
      `${BODY}if (require.main === module) main();\n`,
    ],
    [
      'module === require.main',
      'scripts/migrate.js',
      `${BODY}if (module === require.main) main();\n`,
    ],
    ['import.meta.main', 'scripts/migrate.mjs', `${BODY}if (import.meta.main) main();\n`],
    [
      'import.meta.url compared with argv',
      'scripts/migrate.mjs',
      `import { pathToFileURL } from 'node:url';\n${BODY}if (import.meta.url === pathToFileURL(process.argv[1]).href) main();\n`,
    ],
  ])('%s', async (_name, file, source) => {
    const actions = await actionsOf(file, source);
    expect(actions.map((action) => action.name)).toEqual(['migrate']);
    expect(actions[0]?.trigger).toMatchObject({ kind: 'bin', command: 'migrate' });
  });

  it('is found by what it does when nothing says it is a program', async () => {
    const actions = await actionsOf('scripts/migrate.js', `${BODY}main();\n`);
    expect(actions.map((action) => action.name)).toEqual(['migrate']);
    expect(actions[0]?.trigger).toEqual({ kind: 'bin', detector: 'start' });
  });

  it('is not guessed for a file that only declares things', async () => {
    expect(await actionsOf('src/table.js', `${BODY}const table = main();\n`)).toEqual([]);
  });
});
