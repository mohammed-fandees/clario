import { Compile } from 'typebox/compile';
import { type CgraphIssue, sortIssues, toSchemaIssues, type ValidatorError } from './issues.ts';
import { findReferenceIssues } from './references.ts';
import {
  CGRAPH_FORMAT_VERSION,
  type CgraphDocument,
  cgraphJsonSchema,
  lenientJsonSchema,
} from './schema.ts';

/**
 * `exact`: written for this reader's minor version or older; fully validated.
 * `newer-minor`: written by a newer 1.x generator; may contain fields or enum
 * values this reader does not know, so treat unrecognised values as opaque.
 */
export type CgraphCompatibility = 'exact' | 'newer-minor';

export type CgraphParseResult =
  | { ok: true; document: CgraphDocument; compatibility: CgraphCompatibility }
  | { ok: false; issues: CgraphIssue[] };

const [SUPPORTED_MAJOR, SUPPORTED_MINOR] = CGRAPH_FORMAT_VERSION.split('.').map(Number) as [
  number,
  number,
];

const validators = {
  exact: Compile(cgraphJsonSchema),
  'newer-minor': Compile(lenientJsonSchema),
};
const schemas = { exact: cgraphJsonSchema, 'newer-minor': lenientJsonSchema };

const versionIssue = (message: string): CgraphParseResult => ({
  ok: false,
  issues: [{ kind: 'version', path: '/formatVersion', message }],
});

/** Validates an already-parsed JSON value as a .cgraph document. */
export function parseCgraph(input: unknown): CgraphParseResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      issues: [{ kind: 'schema', path: '', message: 'must be a .cgraph object' }],
    };
  }

  const version = (input as { formatVersion?: unknown }).formatVersion;
  if (version === undefined) return versionIssue('is required');
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
    return versionIssue('must be a semantic version like 1.0.0');
  }

  const [major, minor] = version.split('.').map(Number) as [number, number];
  if (major !== SUPPORTED_MAJOR) {
    return versionIssue(`is ${version}, but this reader supports ${SUPPORTED_MAJOR}.x only`);
  }

  const compatibility: CgraphCompatibility = minor > SUPPORTED_MINOR ? 'newer-minor' : 'exact';
  const validator = validators[compatibility];

  if (!validator.Check(input)) {
    const errors = validator.Errors(input) as Iterable<ValidatorError>;
    return { ok: false, issues: sortIssues(toSchemaIssues(errors, schemas[compatibility], input)) };
  }

  const document = input as CgraphDocument;
  const referenceIssues = findReferenceIssues(document);
  if (referenceIssues.length > 0) return { ok: false, issues: sortIssues(referenceIssues) };

  return { ok: true, document, compatibility };
}
