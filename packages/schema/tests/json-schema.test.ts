import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { CGRAPH_FORMAT_VERSION, cgraphJsonSchema } from '../src/index.ts';
import { emptyDocument, loadFixture } from './helpers.ts';

// The published JSON Schema is what non-TypeScript consumers (Python, Go, CI scripts) will use.
// Validating with an independent implementation proves it is standard JSON Schema, not a TypeBox dialect.
const compileWithAjv = () => {
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  ajv.addFormat('date-time', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/);
  return ajv.compile(cgraphJsonSchema);
};

describe('cgraphJsonSchema', () => {
  it('declares draft 2020-12, a stable $id and the format version', () => {
    expect(cgraphJsonSchema.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(cgraphJsonSchema.$id).toBe('https://unpkg.com/@clario/schema/dist/cgraph.schema.json');
    expect(cgraphJsonSchema.title).toBe(`Clario .cgraph document, format ${CGRAPH_FORMAT_VERSION}`);
  });

  it('accepts valid documents under an independent validator (Ajv)', () => {
    const validate = compileWithAjv();
    expect(validate(loadFixture())).toBe(true);
    expect(validate(emptyDocument())).toBe(true);
  });

  it('rejects invalid documents under Ajv too', () => {
    const validate = compileWithAjv();
    const doc = loadFixture();
    doc.edges[0].kind = 'teleport';
    delete doc.nodes[2].span;
    expect(validate(doc)).toBe(false);
    expect(validate.errors?.map((error) => error.instancePath)).toEqual(
      expect.arrayContaining(['/edges/0/kind', '/nodes/2']),
    );
  });
});

describe('published artifact', () => {
  it('ships dist/cgraph.schema.json identical to the exported schema', () => {
    const artifact = JSON.parse(
      readFileSync(new URL('../dist/cgraph.schema.json', import.meta.url), 'utf8'),
    );
    expect(artifact).toEqual(JSON.parse(JSON.stringify(cgraphJsonSchema)));
  });
});
