import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type CgraphDocument, type CgraphIssue, parseCgraph } from '@clario/schema';
import { Failure } from './io.ts';

export function describeIssues(name: string, issues: readonly CgraphIssue[]): string {
  const count = issues.length;
  const lines = issues.map((issue) => `  ${issue.path || '(document)'}: ${issue.message}`);
  return [`${name} has ${count} ${count === 1 ? 'problem' : 'problems'}:`, ...lines].join('\n');
}

/** Reads and validates a map. `name` is how the user wrote the path, so messages echo it. */
export function readDocument(cwd: string, name: string): CgraphDocument {
  let text: string;
  try {
    text = readFileSync(resolve(cwd, name), 'utf8');
  } catch {
    throw new Failure(
      `Can't read ${name}. Run \`clario scan\` to create it, or pass the file with --file.`,
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Failure(`${name} is not valid JSON.`);
  }
  const parsed = parseCgraph(json);
  if (!parsed.ok) throw new Failure(describeIssues(name, parsed.issues));
  return parsed.document;
}
