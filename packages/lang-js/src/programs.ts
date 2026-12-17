import ts from 'typescript';

const isRequireMain = (node: ts.Node): boolean =>
  ts.isPropertyAccessExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'require' &&
  node.name.text === 'main';

const isImportMeta = (node: ts.Node, property: string): boolean =>
  ts.isPropertyAccessExpression(node) &&
  ts.isMetaProperty(node.expression) &&
  node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
  node.name.text === property;

const isModule = (node: ts.Node): boolean => ts.isIdentifier(node) && node.text === 'module';

const isArgv = (node: ts.Node): boolean => /\bprocess\.argv\b/.test(node.getText());

const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken]);

/** `require.main === module`, `import.meta.main`, or `import.meta.url` compared with `process.argv`. */
function isMainGuard(node: ts.Node): boolean {
  if (isImportMeta(node, 'main')) return true;
  if (!ts.isBinaryExpression(node) || !EQUALITY.has(node.operatorToken.kind)) return false;
  const { left, right } = node;
  return (
    (isRequireMain(left) && isModule(right)) ||
    (isModule(left) && isRequireMain(right)) ||
    (isImportMeta(left, 'url') && isArgv(right)) ||
    (isArgv(left) && isImportMeta(right, 'url'))
  );
}

function hasMainGuard(node: ts.Node): boolean {
  return isMainGuard(node) || ts.forEachChild(node, hasMainGuard) === true;
}

/**
 * A file that runs as a program when started directly: it begins with a shebang or tests
 * whether it is the main module. Nothing else marks one, so a file that merely calls a function
 * at its top level is not guessed to be a program.
 */
export function isProgram(sourceFile: ts.SourceFile): boolean {
  return sourceFile.text.startsWith('#!') || hasMainGuard(sourceFile);
}
