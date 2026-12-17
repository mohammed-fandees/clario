import ts from 'typescript';
import { scriptKindOf } from './languages.ts';

/**
 * Deepest syntax nesting a file may have and still be analyzed. TypeScript's parser,
 * binder and checker recurse once or more per level; real code stays far below this
 * (tens of levels), while a stack of about 500 levels is already close to overflowing
 * with the default Node stack. Deeper files are generated or hostile and are skipped.
 */
export const MAX_SYNTAX_DEPTH = 256;

export const TOO_DEEP = `too deeply nested (more than ${MAX_SYNTAX_DEPTH} levels)`;

/** Walks with an explicit stack: a deep tree must not overflow the check that rejects it. */
export function syntaxDepth(root: ts.Node): number {
  let deepest = 0;
  const stack: [ts.Node, number][] = [[root, 0]];
  for (let top = stack.pop(); top; top = stack.pop()) {
    const [node, depth] = top;
    if (depth > deepest) deepest = depth;
    if (depth > MAX_SYNTAX_DEPTH) return depth;
    ts.forEachChild(node, (child) => {
      stack.push([child, depth + 1]);
    });
  }
  return deepest;
}

export function isStackOverflow(error: unknown): boolean {
  return error instanceof RangeError && /call stack/i.test(error.message);
}

/** Why a file can't be analyzed, or null when it is safe to hand to the compiler. */
export function unsafeReason(path: string, text: string): string | null {
  try {
    const sourceFile = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      false,
      scriptKindOf(path),
    );
    return syntaxDepth(sourceFile) > MAX_SYNTAX_DEPTH ? TOO_DEEP : null;
  } catch (error) {
    if (isStackOverflow(error)) return TOO_DEEP;
    throw error;
  }
}
