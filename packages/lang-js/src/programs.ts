import ts from 'typescript';
import { unwrap } from './extract.ts';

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

/** A file that runs as a program by its own account: a shebang, or a test for the main module. */
export function isProgram(sourceFile: ts.SourceFile): boolean {
  return sourceFile.text.startsWith('#!') || hasMainGuard(sourceFile);
}

/** `run()`, `await run()`, `void run()`, `new Server()`. */
function isCallMade(expression: ts.Expression): boolean {
  const value = unwrap(expression);
  if (ts.isAwaitExpression(value) || ts.isVoidExpression(value))
    return isCallMade(value.expression);
  return ts.isCallExpression(value) || ts.isNewExpression(value);
}

/** `{ fetch(request) {} }`: functions handed to whoever loads the file. */
const holdsFunctions = (value: ts.Expression): boolean =>
  ts.isObjectLiteralExpression(value) &&
  value.properties.some(
    (property) =>
      ts.isMethodDeclaration(property) ||
      (ts.isPropertyAssignment(property) && ts.isFunctionLike(unwrap(property.initializer))),
  );

/** The value a file declares under this name with `const app = …`. */
function declaredValue(sourceFile: ts.SourceFile, name: string): ts.Expression | undefined {
  return sourceFile.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find(({ name: declared }) => ts.isIdentifier(declared) && declared.text === name)?.initializer;
}

/**
 * A file that does something when it is loaded: a call made for its effect at the top level, or a
 * made thing or handlers as its default export, which is how a worker hands over its server. A constant made
 * by a call is a declaration, as in every file of components.
 */
export function isActive(sourceFile: ts.SourceFile): boolean {
  const acts = (node: ts.Node): boolean => {
    if (ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isVariableStatement(node)) {
      return false;
    }
    if (ts.isExpressionStatement(node)) {
      const { expression } = node;
      // `process.exitCode = await main()`
      return isCallMade(ts.isBinaryExpression(expression) ? expression.right : expression);
    }
    if (ts.isExportAssignment(node)) {
      const value = unwrap(node.expression);
      const made = ts.isIdentifier(value) ? declaredValue(sourceFile, value.text) : value;
      return made !== undefined && (isCallMade(made) || holdsFunctions(unwrap(made)));
    }
    return ts.forEachChild(node, acts) === true;
  };
  return acts(sourceFile);
}
