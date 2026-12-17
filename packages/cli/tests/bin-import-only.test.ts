import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { clario, writeProject } from './helpers.ts';

it('a bin that only imports the file that starts the program gets an action', async () => {
  const dir = writeProject({
    'package.json': '{"name":"srv","bin":{"srv":"bin/srv.js"}}',
    'bin/srv.js': "import '../src/server.js';\n",
    'src/server.js':
      "import http from 'node:http';\nfunction start() { return http.createServer().listen(3000); }\nstart();\n",
  });
  expect((await clario(['scan'], { cwd: dir })).code).toBe(0);
  const doc = JSON.parse(readFileSync(join(dir, 'project.cgraph'), 'utf8'));
  expect(doc.actions.map((a: { name: string }) => a.name)).toEqual(['srv']);
  expect(doc.actions[0].trigger).toMatchObject({ kind: 'bin', command: 'srv' });
});
