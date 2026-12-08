export type CgraphIssueKind = 'version' | 'schema' | 'reference';

export interface CgraphIssue {
  kind: CgraphIssueKind;
  /** JSON Pointer to the offending value; "" is the document itself. */
  path: string;
  message: string;
}

/** Error shape produced by the TypeBox compiler (Ajv-compatible fields). */
export interface ValidatorError {
  keyword: string;
  schemaPath: string;
  instancePath: string;
  params: Record<string, unknown>;
  message: string;
}

const join = (base: string, key: string) =>
  `${base}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;

const resolvePointer = (root: unknown, pointer: string): unknown =>
  pointer
    .replace(/^#?\/?/, '')
    .split('/')
    .filter(Boolean)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      root,
    );

/**
 * Turns raw validator errors into one readable issue per path.
 * `schema` and `instance` are needed to explain if/then failures, which the
 * validator reports only as "must match then".
 */
export function toSchemaIssues(
  errors: Iterable<ValidatorError>,
  schema: unknown,
  instance: unknown,
): CgraphIssue[] {
  const issues: CgraphIssue[] = [];
  const add = (path: string, message: string) => issues.push({ kind: 'schema', path, message });

  for (const error of errors) {
    const { keyword, instancePath, params } = error;
    switch (keyword) {
      case 'boolean':
        // A `false` schema matched: an extra object key or an array item past the tuple length.
        add(instancePath, 'is not allowed');
        break;
      case 'required':
        for (const key of params.requiredProperties as string[])
          add(join(instancePath, key), 'is required');
        break;
      case 'additionalProperties':
        for (const key of params.additionalProperties as string[])
          add(join(instancePath, key), 'is not allowed');
        break;
      case 'enum':
        add(instancePath, `must be one of: ${(params.allowedValues as unknown[]).join(', ')}`);
        break;
      case 'const':
        add(instancePath, `must be ${JSON.stringify(params.allowedValue)}`);
        break;
      case 'format':
        add(instancePath, `must be a valid ${String(params.format)}`);
        break;
      case 'pattern':
        add(instancePath, `must match ${String(params.pattern)}`);
        break;
      case 'if': {
        const branch = resolvePointer(schema, error.schemaPath) as {
          then?: { required?: string[] };
        };
        const value = resolvePointer(instance, instancePath) as Record<string, unknown>;
        for (const key of branch.then?.required ?? []) {
          if (!(key in value)) add(join(instancePath, key), 'is required');
        }
        break;
      }
      default:
        add(instancePath, error.message);
    }
  }

  return uniqueByPath(issues);
}

export function uniqueByPath(issues: CgraphIssue[]): CgraphIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => !seen.has(issue.path) && seen.add(issue.path));
}

/** Orders JSON Pointers segment by segment, comparing array indexes numerically. */
export function comparePaths(a: string, b: string): number {
  const left = a.split('/');
  const right = b.split('/');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const l = left[i] as string;
    const r = right[i] as string;
    if (l === r) continue;
    const ln = Number(l);
    const rn = Number(r);
    if (l !== '' && r !== '' && Number.isInteger(ln) && Number.isInteger(rn)) return ln - rn;
    return l < r ? -1 : 1;
  }
  return left.length - right.length;
}

export const sortIssues = (issues: CgraphIssue[]): CgraphIssue[] =>
  [...issues].sort((a, b) => comparePaths(a.path, b.path));
