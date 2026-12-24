import type { CgraphNode } from '@clario/schema';
import ts from 'typescript';
import { scriptKindOf } from './languages.ts';
import { ENDERS } from './syntax.ts';

export interface SourceInput {
  /** Module id: project-relative path with forward slashes, e.g. "src/routes/auth.js". */
  path: string;
  text: string;
}

export interface ModuleFacts {
  path: string;
  /** Every function-like declaration in the file, sorted by id. */
  nodes: CgraphNode[];
}

type NodeKind = CgraphNode['kind'];
type Modifier = NonNullable<CgraphNode['modifiers']>[number];
type FunctionNode = ts.SignatureDeclaration & { body?: ts.Node | undefined };

/**
 * Where a node sits. `exportRoot` is the top-level name a declaration hangs off
 * (a class, object or function), or null inside function bodies, where nothing
 * can be exported.
 */
interface Context {
  scope: string[];
  exportRoot: string | null;
}

const MAX_PARAM_LENGTH = 40;

export function extractModule({ path, text }: SourceInput): ModuleFacts {
  const scriptKind = scriptKindOf(path);
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind);
  return { path, nodes: collectNodes(sourceFile, path).nodes };
}

export interface CollectedNodes {
  nodes: CgraphNode[];
  /** The function-like syntax node behind each node id, for linking calls to it. */
  declarations: Map<ts.Node, string>;
}

const COMMONJS_EXPORT = /^(?:module\.)?exports(?:\.[A-Za-z_$][\w$]*)?$/;

/** `module.exports`, `module.exports.name` or `exports.name` as written, else undefined. */
function commonJsExportLabel(target: ts.Expression): string | undefined {
  if (!ts.isPropertyAccessExpression(target)) return undefined;
  const text = target.getText();
  return COMMONJS_EXPORT.test(text) && text !== 'exports' ? text : undefined;
}

export function collectNodes(sourceFile: ts.SourceFile, path: string): CollectedNodes {
  const collector = new Collector(sourceFile, path);
  for (const statement of sourceFile.statements) {
    collector.visit(statement, { scope: [], exportRoot: null }, true);
  }
  return { nodes: collector.finish(), declarations: collector.declarations };
}

/** They take a function and give back a handle, not a function. */
const SCHEDULERS = new Set([
  'setTimeout',
  'setInterval',
  'setImmediate',
  'requestAnimationFrame',
  'requestIdleCallback',
]);

/** `./db`, `@/db`, `~/db`, `#db`: the project's own files, by path or by the usual aliases. */
const OWN_FILE = /^(?:[.~#]|@\/)/;

export function packageNames(sourceFile: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier))
      continue;
    if (OWN_FILE.test(statement.moduleSpecifier.text)) continue;
    const { importClause } = statement;
    const bindings = importClause?.namedBindings;
    if (importClause?.name) names.add(importClause.name.text);
    if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
  }
  return names;
}

/**
 * The function a call wraps: its first argument and the only function in it, through calls in
 * calls. Only for a plain call or one on a package: `items.map(fn)` gives back items, no function.
 */
export function wrappedFunction(
  value: ts.Expression,
  packages: ReadonlySet<string>,
): { fn: ts.ArrowFunction | ts.FunctionExpression; through: ts.CallExpression[] } | undefined {
  const through: ts.CallExpression[] = [];
  for (let current = unwrap(value); ts.isCallExpression(current); ) {
    const callee = unwrap(current.expression);
    const isWrapper = ts.isIdentifier(callee)
      ? !SCHEDULERS.has(callee.text)
      : ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        packages.has(callee.expression.text);
    const [first, ...rest] = current.arguments;
    if (!isWrapper || !first || rest.some((arg) => isFunctionExpression(unwrap(arg)))) return;
    through.push(current);
    const inner = unwrap(first);
    if (isFunctionExpression(inner)) return { fn: inner, through };
    current = inner;
  }
  return undefined;
}

class Collector {
  private readonly emitted: { node: CgraphNode; exportRoot: string | null }[] = [];
  private readonly exportedNames = new Set<string>();
  private readonly symbolCounts = new Map<string, number>();
  private readonly anonymousCounts = new Map<string, number>();
  readonly declarations = new Map<ts.Node, string>();
  /** Names a whole package goes by here: `React`, `_`. */
  private readonly packages: ReadonlySet<string>;

  constructor(
    private readonly sourceFile: ts.SourceFile,
    private readonly path: string,
  ) {
    this.packages = packageNames(sourceFile);
  }

  finish(): CgraphNode[] {
    return (
      this.emitted
        .map(({ node, exportRoot }) =>
          exportRoot !== null && this.exportedNames.has(exportRoot)
            ? { ...node, exported: true }
            : node,
        )
        // Ids are unique (see emit), so no two entries compare equal.
        .sort((a, b) => (a.id < b.id ? -1 : 1))
    );
  }

  visit(node: ts.Node, ctx: Context, topLevel = false): void {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) {
      return;
    }

    if (ts.isFunctionDeclaration(node)) {
      if (!node.body) return;
      const name = node.name?.text ?? 'default';
      this.trackExport(node, name, topLevel);
      this.emit(ctx, name, node, 'function', { exportRoot: topLevel ? name : null });
      return;
    }

    if (ts.isClassDeclaration(node)) {
      const name = node.name?.text ?? 'default';
      this.trackExport(node, name, topLevel);
      this.visitClass(node, { scope: [...ctx.scope, name], exportRoot: topLevel ? name : null });
      return;
    }

    if (ts.isVariableStatement(node)) {
      const exported = topLevel && hasModifier(node, ts.SyntaxKind.ExportKeyword);
      for (const declaration of node.declarationList.declarations) {
        if (!declaration.initializer) continue;
        if (!ts.isIdentifier(declaration.name)) {
          this.visit(declaration.initializer, inBody(ctx));
          continue;
        }
        const name = declaration.name.text;
        if (exported) this.exportedNames.add(name);
        this.visitNamedValue(declaration.initializer, ctx, name, topLevel ? name : null);
      }
      return;
    }

    if (ts.isExportAssignment(node)) {
      const expression = unwrap(node.expression);
      if (ts.isIdentifier(expression)) {
        this.exportedNames.add(expression.text);
        return;
      }
      this.exportedNames.add('default');
      this.visitNamedValue(expression, ctx, 'default', 'default');
      return;
    }

    if (ts.isExportDeclaration(node)) {
      // Re-exports from other modules are resolved with imports, not here.
      if (!node.moduleSpecifier && node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const element of node.exportClause.elements) {
          this.exportedNames.add((element.propertyName ?? element.name).getText(this.sourceFile));
        }
      }
      return;
    }

    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (this.visitCommonJsExport(node, ctx) || this.visitAssignment(node, ctx))
    ) {
      return;
    }

    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      this.visitCall(node, ctx);
      return;
    }

    if (isFunctionExpression(node)) {
      this.emit(ctx, this.nextAnonymous(ctx, 'fn'), node, 'function', { exportRoot: null });
      return;
    }

    if (ts.isClassExpression(node)) {
      const name = node.name?.text ?? this.nextAnonymous(ctx, 'class');
      this.visitClass(node, { scope: [...ctx.scope, name], exportRoot: null });
      return;
    }

    if (ts.isObjectLiteralExpression(node)) {
      this.visitObject(node, inBody(ctx));
      return;
    }

    ts.forEachChild(node, (child) => this.visit(child, ctx));
  }

  /** A value bound to a name: `const name = value`, `export default value`, `name: value`. */
  private visitNamedValue(
    value: ts.Expression,
    ctx: Context,
    name: string,
    exportRoot: string | null,
    kind: NodeKind = 'function',
  ): void {
    const expression = unwrap(value);
    if (isFunctionExpression(expression)) {
      this.emit(ctx, name, expression, kind, { exportRoot });
    } else if (ts.isClassExpression(expression)) {
      this.visitClass(expression, { scope: [...ctx.scope, name], exportRoot });
    } else if (ts.isObjectLiteralExpression(expression)) {
      this.visitObject(expression, { scope: [...ctx.scope, name], exportRoot });
    } else {
      this.visitWrapped(expression, ctx, name);
    }
  }

  /** `const requireUser = createMiddleware(async (c, next) => …)` names the function `requireUser`. */
  private visitWrapped(expression: ts.Expression, ctx: Context, name: string): void {
    const isName = name !== 'default' && !ENDERS.test(name);
    const wrapped = isName ? wrappedFunction(expression, this.packages) : undefined;
    const options = name === 'default' ? undefined : this.optionsOf(expression);
    if (options) {
      this.visitObject(options, { scope: [...ctx.scope, name], exportRoot: null });
      return;
    }
    if (!wrapped) {
      this.visit(expression, inBody(ctx));
      return;
    }
    for (const call of wrapped.through) {
      for (const arg of call.arguments.slice(1)) {
        this.visit(arg, { scope: [...ctx.scope, name], exportRoot: null });
      }
    }
    this.emit(ctx, name, wrapped.fn, 'callback', { exportRoot: null });
  }

  /** The only argument of a plain call, when that is an object: `useMutation({ mutationFn })`. */
  private optionsOf(value: ts.Expression): ts.ObjectLiteralExpression | undefined {
    const call = unwrap(value);
    if (!ts.isCallExpression(call) || !ts.isIdentifier(unwrap(call.expression))) return undefined;
    const [only] = call.arguments;
    const options = only && call.arguments.length === 1 ? unwrap(only) : undefined;
    return options && ts.isObjectLiteralExpression(options) ? options : undefined;
  }

  private visitClass(node: ts.ClassLikeDeclaration, ctx: Context): void {
    for (const member of node.members) {
      const isStatic = hasModifier(member, ts.SyntaxKind.StaticKeyword);
      const isPrivate =
        (member.name !== undefined && ts.isPrivateIdentifier(member.name)) ||
        hasModifier(member, ts.SyntaxKind.PrivateKeyword);
      const modifiers: Modifier[] = [];
      if (isStatic) modifiers.push('static');
      if (isPrivate) modifiers.push('private');
      const prefix = isStatic ? 'static:' : '';

      if (ts.isConstructorDeclaration(member)) {
        if (member.body)
          this.emit(ctx, 'constructor', member, 'constructor', { exportRoot: ctx.exportRoot });
      } else if (ts.isMethodDeclaration(member)) {
        if (!member.body) continue;
        const name = this.memberName(member.name);
        this.emit(ctx, `${prefix}${name}`, member, 'method', {
          exportRoot: ctx.exportRoot,
          name,
          modifiers,
        });
      } else if (ts.isGetAccessorDeclaration(member) || ts.isSetAccessorDeclaration(member)) {
        if (!member.body) continue;
        const accessor = ts.isGetAccessorDeclaration(member) ? 'get' : 'set';
        const name = this.memberName(member.name);
        this.emit(ctx, `${prefix}${accessor}:${name}`, member, 'method', {
          exportRoot: ctx.exportRoot,
          name,
          modifiers: [...modifiers, accessor],
        });
      } else if (ts.isPropertyDeclaration(member) && member.initializer) {
        const initializer = unwrap(member.initializer);
        if (isFunctionExpression(initializer)) {
          const name = this.memberName(member.name);
          this.emit(ctx, `${prefix}${name}`, initializer, 'method', {
            exportRoot: ctx.exportRoot,
            name,
            modifiers,
          });
        } else {
          this.visitWrapped(initializer, ctx, this.memberName(member.name));
        }
      } else {
        ts.forEachChild(member, (child) => this.visit(child, inBody(ctx)));
      }
    }
  }

  private visitObject(node: ts.ObjectLiteralExpression, ctx: Context): void {
    for (const property of node.properties) {
      if (ts.isMethodDeclaration(property)) {
        this.emit(ctx, this.memberName(property.name), property, 'method', {
          exportRoot: ctx.exportRoot,
        });
      } else if (ts.isGetAccessorDeclaration(property) || ts.isSetAccessorDeclaration(property)) {
        const accessor = ts.isGetAccessorDeclaration(property) ? 'get' : 'set';
        const name = this.memberName(property.name);
        this.emit(ctx, `${accessor}:${name}`, property, 'method', {
          exportRoot: ctx.exportRoot,
          name,
          modifiers: [accessor],
        });
      } else if (ts.isPropertyAssignment(property)) {
        const name = this.memberName(property.name);
        this.visitNamedValue(property.initializer, ctx, name, ctx.exportRoot, 'method');
      } else {
        ts.forEachChild(property, (child) => this.visit(child, inBody(ctx)));
      }
    }
  }

  private visitCall(node: ts.CallExpression | ts.NewExpression, ctx: Context): void {
    const callee = unwrap(node.expression);
    const args = node.arguments ?? ts.factory.createNodeArray<ts.Expression>();

    if (ts.isCallExpression(node) && isFunctionExpression(callee)) {
      this.emit(ctx, this.nextAnonymous(ctx, 'iife'), callee, 'function', { exportRoot: null });
      for (const arg of args) this.visit(arg, inBody(ctx));
      return;
    }

    // Chained calls such as `promise.then(a).catch(b)` hold callbacks in the callee too.
    this.visit(node.expression, inBody(ctx));

    const label = `${ts.isNewExpression(node) ? 'new ' : ''}${calleeLabel(callee)}`;
    const first = args[0];
    const literal =
      first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
        ? `'${first.text.replaceAll("'", "\\'")}'`
        : '';
    const call = `${label}(${literal})`;

    let callbackIndex = 0;
    for (const arg of args) {
      const expression = unwrap(arg);
      if (isFunctionExpression(expression)) {
        const segment = `${call}$${callbackIndex++}`;
        const ownName = ts.isFunctionExpression(expression) ? expression.name?.text : undefined;
        this.emit(ctx, segment, expression, 'callback', {
          exportRoot: null,
          name: ownName ?? segment,
        });
      } else if (ts.isClassExpression(expression)) {
        const segment = `${call}$${callbackIndex++}`;
        this.visitClass(expression, { scope: [...ctx.scope, segment], exportRoot: null });
      } else if (ts.isObjectLiteralExpression(expression)) {
        this.visitObject(expression, { scope: [...ctx.scope, call], exportRoot: null });
      } else {
        this.visit(expression, inBody(ctx));
      }
    }
  }

  /** Handles `X.prototype.m = fn`, `name = fn` and `a.b = fn`; returns false for anything else. */
  /**
   * `module.exports = value`, `module.exports.name = value` and `exports.name = value` at the top of
   * a file: what the file hands to `require`. The functions in them are exported, as with `export`.
   */
  private visitCommonJsExport(node: ts.BinaryExpression, ctx: Context): boolean {
    if (ctx.scope.length > 0) return false;
    const label = commonJsExportLabel(unwrap(node.left));
    if (!label) return false;
    const value = unwrap(node.right);

    if (ts.isIdentifier(value)) {
      this.exportedNames.add(value.text);
      return true;
    }
    if (
      !isFunctionExpression(value) &&
      !ts.isObjectLiteralExpression(value) &&
      !ts.isClassExpression(value)
    ) {
      return false;
    }
    this.exportedNames.add(label);
    if (ts.isObjectLiteralExpression(value)) this.exportReferencedNames(value);
    this.visitNamedValue(value, ctx, label, label);
    return true;
  }

  /** `{ parse, stringify: stringifyValue }`: the functions declared elsewhere that an object hands out. */
  private exportReferencedNames(object: ts.ObjectLiteralExpression): void {
    for (const property of object.properties) {
      if (ts.isShorthandPropertyAssignment(property)) this.exportedNames.add(property.name.text);
      else if (ts.isPropertyAssignment(property) && ts.isIdentifier(unwrap(property.initializer))) {
        this.exportedNames.add((unwrap(property.initializer) as ts.Identifier).text);
      }
    }
  }

  private visitAssignment(node: ts.BinaryExpression, ctx: Context): boolean {
    const value = unwrap(node.right);
    if (
      !isFunctionExpression(value) &&
      !ts.isObjectLiteralExpression(value) &&
      !ts.isClassExpression(value) &&
      !wrappedFunction(value, this.packages)
    ) {
      return false;
    }
    const target = unwrap(node.left);

    if (
      ts.isPropertyAccessExpression(target) &&
      ts.isPropertyAccessExpression(target.expression) &&
      target.expression.name.text === 'prototype'
    ) {
      const owner = calleeLabel(target.expression.expression);
      this.visitNamedValue(
        value,
        { scope: [...ctx.scope, owner], exportRoot: null },
        target.name.text,
        null,
        'method',
      );
      return true;
    }

    if (ts.isIdentifier(target) || ts.isPropertyAccessExpression(target)) {
      this.visitNamedValue(value, ctx, calleeLabel(target), null);
      return true;
    }
    return false;
  }

  private emit(
    ctx: Context,
    segment: string,
    fn: FunctionNode,
    kind: NodeKind,
    options: { exportRoot: string | null; name?: string; modifiers?: Modifier[] },
  ): void {
    const base = [...ctx.scope, segment].join('.');
    const count = (this.symbolCounts.get(base) ?? 0) + 1;
    this.symbolCounts.set(base, count);
    const unique = count === 1 ? segment : `${segment}~${count}`;
    const scope = [...ctx.scope, unique];

    const node: CgraphNode = {
      id: `${this.path}#${scope.join('.')}`,
      kind,
      name: options.name ?? segment,
      module: this.path,
      span: this.spanOf(fn),
      params: fn.parameters
        .filter((p) => p.name.getText(this.sourceFile) !== 'this')
        .map((p) => this.paramLabel(p)),
    };
    if (hasModifier(fn, ts.SyntaxKind.AsyncKeyword)) node.async = true;
    if ((fn as { asteriskToken?: ts.AsteriskToken }).asteriskToken) node.generator = true;
    if (options.modifiers && options.modifiers.length > 0) node.modifiers = options.modifiers;
    this.emitted.push({ node, exportRoot: options.exportRoot });
    this.declarations.set(fn, node.id);

    const bodyCtx: Context = { scope, exportRoot: null };
    for (const parameter of fn.parameters) {
      if (parameter.initializer) this.visit(parameter.initializer, bodyCtx);
    }
    if (fn.body) this.visit(fn.body, bodyCtx);
  }

  private trackExport(node: ts.Node, name: string, topLevel: boolean): void {
    if (topLevel && hasModifier(node, ts.SyntaxKind.ExportKeyword)) this.exportedNames.add(name);
  }

  private nextAnonymous(ctx: Context, prefix: string): string {
    const key = `${ctx.scope.join('.')}|${prefix}`;
    const index = this.anonymousCounts.get(key) ?? 0;
    this.anonymousCounts.set(key, index + 1);
    return `${prefix}$${index}`;
  }

  private memberName(name: ts.PropertyName): string {
    if (ts.isIdentifier(name) || ts.isPrivateIdentifier(name)) return name.text;
    if (ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
    return name.getText(this.sourceFile);
  }

  private paramLabel(parameter: ts.ParameterDeclaration): string {
    const raw = parameter.name.getText(this.sourceFile).replace(/\s+/g, ' ');
    const label = parameter.dotDotDotToken ? `...${raw}` : raw;
    return label.length > MAX_PARAM_LENGTH ? `${label.slice(0, MAX_PARAM_LENGTH - 1)}…` : label;
  }

  private spanOf(node: ts.Node): [number, number, number, number] {
    const start = this.sourceFile.getLineAndCharacterOfPosition(node.getStart(this.sourceFile));
    const end = this.sourceFile.getLineAndCharacterOfPosition(node.getEnd());
    return [start.line + 1, start.character, end.line + 1, end.character];
  }
}

const inBody = (ctx: Context): Context => ({ scope: ctx.scope, exportRoot: null });

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false)
  );
}

function isFunctionExpression(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

/** Strips parentheses and type-only wrappers that do not change the runtime value. */
export function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** A short, stable label for a callee: `router.post`, `app.route().get`, `items[].map`. */
export function calleeLabel(expression: ts.Expression): string {
  const node = unwrap(expression);
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text;
  if (node.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  if (node.kind === ts.SyntaxKind.SuperKeyword) return 'super';
  if (ts.isPropertyAccessExpression(node))
    return `${calleeLabel(node.expression)}.${node.name.text}`;
  if (ts.isElementAccessExpression(node)) return `${calleeLabel(node.expression)}[]`;
  if (ts.isCallExpression(node)) return `${calleeLabel(node.expression)}()`;
  return 'expr';
}
