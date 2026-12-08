import ts from 'typescript';

export const SCRIPT_KINDS: Readonly<Record<string, ts.ScriptKind>> = {
  '.js': ts.ScriptKind.JS,
  '.mjs': ts.ScriptKind.JS,
  '.cjs': ts.ScriptKind.JS,
  '.jsx': ts.ScriptKind.JSX,
  '.ts': ts.ScriptKind.TS,
  '.mts': ts.ScriptKind.TS,
  '.cts': ts.ScriptKind.TS,
  '.tsx': ts.ScriptKind.TSX,
};

export function scriptKindOf(path: string): ts.ScriptKind {
  const kind = SCRIPT_KINDS[path.slice(path.lastIndexOf('.'))];
  if (kind === undefined) throw new Error(`Unsupported file type: ${path}`);
  return kind;
}

export function languageOf(path: string): 'javascript' | 'typescript' {
  const kind = scriptKindOf(path);
  return kind === ts.ScriptKind.TS || kind === ts.ScriptKind.TSX ? 'typescript' : 'javascript';
}
