// Writes the JSON Schema next to the bundle so non-TypeScript consumers can use it
// via "@clario/schema/cgraph.schema.json" or unpkg.
import { writeFile } from 'node:fs/promises';
import { cgraphJsonSchema } from '../dist/index.mjs';

const target = new URL('../dist/cgraph.schema.json', import.meta.url);
await writeFile(target, `${JSON.stringify(cgraphJsonSchema, null, 2)}\n`);
