import type { CallSite, ValueRef } from '@clario/core';
import ts from 'typescript';
import { calleeLabel, unwrap } from './extract.ts';
import { loopRows } from './loops.ts';
import type { Names } from './names.ts';
import { calleeName, position, requiredModule, setValue, shorten } from './syntax.ts';

/** How many variable initializers deep a value is followed; enough for `const app = express()`. */
const MAX_BINDING_DEPTH = 6;

/** Calls as facts for plugins: what each is made on, given and returns, without any syntax. */
export class Values {
  private readonly sites = new Map<ts.Node, CallSite>();
  /** Calls whose parts are still being read. */
  private readonly describing = new Set<CallSite>();
  /** What each function returns; null when nobody can tell. */
  private readonly returned = new Map<string, ValueRef | null>();

  constructor(private readonly names: Names) {}

  /** A call as a language-neutral fact, for entry detectors. */
  describeCall(call: ts.CallExpression | ts.NewExpression, owner: string): CallSite {
    const cached = this.sites.get(call);
    if (cached) return cached;
    const sourceFile = call.getSourceFile();
    const moduleId = this.names.moduleOf(call);
    const callee = unwrap(call.expression);
    const isNew = ts.isNewExpression(call);
    const site: CallSite = {
      module: moduleId,
      owner,
      callee: `${isNew ? 'new ' : ''}${calleeLabel(callee)}`,
      args: [],
      at: position(sourceFile, call),
    };
    this.sites.set(call, site);
    this.describing.add(site);
    site.args = (call.arguments ?? []).map((arg) => this.valueOf(arg, owner, 0));
    if (ts.isPropertyAccessExpression(callee)) site.method = callee.name.text;
    const target = this.names.resolveCallee(callee, isNew, moduleId);
    if (target) {
      site.target = target.kind === 'project' ? target.id : `${target.module}#${target.path}`;
    }
    const result = target?.kind === 'project' && !isNew ? this.returnedBy(target.id) : null;
    if (result) site.result = result;
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      site.receiver = this.valueOf(callee.expression, owner, 0);
      const type = this.names.typeOf(callee.expression);
      if (type) site.receiverType = type;
    }
    this.describing.delete(site);
    return site;
  }

  /**
   * A call made from a `forEach` over a literal list, with the callback's parameters replaced by
   * what each row holds: `routes.forEach(([method, path, handler]) => app[method](path, handler))`
   * is one `app.get(...)`-like fact per row. Detectors see them as separate calls.
   */
  expandLoopCall(call: ts.CallExpression | ts.NewExpression, owner: string): CallSite[] {
    if (!ts.isCallExpression(call)) return [];
    const rows = loopRows(call, (identifier) => {
      const declaration = this.names.checker.getSymbolAtLocation(identifier)?.valueDeclaration;
      return declaration && ts.isVariableDeclaration(declaration)
        ? declaration.initializer
        : undefined;
    });
    if (rows.length === 0) return [];
    const base = this.describeCall(call, owner);
    const callee = unwrap(call.expression);
    const sites: CallSite[] = [];
    for (const row of rows) {
      let substituted = false;
      const pick = (expression: ts.Expression): ts.Expression => {
        const value = unwrap(expression);
        const item = ts.isIdentifier(value) ? row.get(value.text) : undefined;
        if (item) substituted = true;
        return item ?? value;
      };
      const site: CallSite = {
        ...base,
        args: (call.arguments ?? []).map((arg) => this.valueOf(pick(arg), owner, 0)),
      };
      if (ts.isElementAccessExpression(callee)) {
        const key = unwrap(pick(callee.argumentExpression));
        site.callee = `${calleeLabel(callee.expression)}.${ts.isStringLiteralLike(key) ? key.text : '[]'}`;
        if (ts.isStringLiteralLike(key)) site.method = key.text;
        site.receiver = this.valueOf(callee.expression, owner, 0);
      }
      if (substituted) sites.push(site);
    }
    return sites;
  }

  private valueOf(expression: ts.Expression, owner: string, depth: number): ValueRef {
    const value = unwrap(expression);
    if (ts.isAwaitExpression(value)) return this.valueOf(value.expression, owner, depth);
    const text = this.textOf(value, owner, depth);
    if (text !== null) return { kind: 'string', value: text };
    if (ts.isArrayLiteralExpression(value)) {
      const items = value.elements.map((item) =>
        this.valueOf(ts.isSpreadElement(item) ? item.expression : item, owner, depth),
      );
      return { kind: 'list', items };
    }
    const required = requiredModule(value);
    if (required) {
      const symbol = this.names.requiredSymbol(required);
      const fn = symbol && this.names.functionOfSymbol(symbol, false);
      if (fn) return { kind: 'function', node: fn };
      const exported = symbol && this.valueOfSymbol(symbol, depth);
      if (exported) return exported;
    }
    if (ts.isCallExpression(value) || ts.isNewExpression(value)) {
      const site = this.describeCall(value, owner);
      // A call that leads back to itself says nothing, and facts must not hold themselves.
      if (this.describing.has(site)) return { kind: 'unknown', text: shorten(value.getText()) };
      return { kind: 'call', site };
    }
    const fn = this.names.functionTarget(value);
    if (fn) return { kind: 'function', node: fn };
    const name = calleeName(value);
    const symbol = name && this.names.checker.getSymbolAtLocation(name);
    const named = symbol && this.valueOfSymbol(symbol, depth);
    if (named) return named;
    const external = this.names.externalTarget(value);
    if (external?.kind === 'external') {
      return { kind: 'package', target: `${external.module}#${external.path}` };
    }
    return { kind: 'unknown', text: shorten(value.getText()) };
  }

  /** A string built from constants, with the parts nobody can tell left as written. */
  private textOf(value: ts.Expression, owner: string, depth: number): string | null {
    if (ts.isStringLiteralLike(value)) return value.text;
    const part = (expression: ts.Expression): string => {
      let ref: ValueRef | undefined =
        depth < MAX_BINDING_DEPTH ? this.valueOf(expression, owner, depth + 1) : undefined;
      while (ref?.kind === 'binding') ref = ref.init;
      return ref?.kind === 'string' ? ref.value : `\${${shorten(expression.getText())}}`;
    };
    if (ts.isTemplateExpression(value)) {
      const spans = value.templateSpans.map((span) => part(span.expression) + span.literal.text);
      return value.head.text + spans.join('');
    }
    if (
      ts.isBinaryExpression(value) &&
      value.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      this.isText(value)
    ) {
      return part(value.left) + part(value.right);
    }
    return null;
  }

  /** `a + b` is a string when either side is written as one. */
  private isText(expression: ts.Expression): boolean {
    const value = unwrap(expression);
    if (ts.isStringLiteralLike(value) || ts.isTemplateExpression(value)) return true;
    return (
      ts.isBinaryExpression(value) &&
      value.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      (this.isText(value.left) || this.isText(value.right))
    );
  }

  /** The value behind a name: a variable, a parameter, or what a property or an export was set to. */
  private valueOfSymbol(symbol: ts.Symbol, depth: number): ValueRef | null {
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.names.checker.getAliasedSymbol(symbol) : symbol;
    const declaration = resolved.valueDeclaration ?? resolved.declarations?.[0];
    if (!declaration || !this.names.moduleOfFile.has(declaration.getSourceFile().fileName))
      return null;
    if (ts.isVariableDeclaration(declaration)) return this.bindingOf(declaration, depth);
    if (ts.isParameter(declaration)) {
      const node = this.names.declarations.get(declaration.parent);
      const index = declaration.parent.parameters.indexOf(declaration);
      return node && ts.isIdentifier(declaration.name) ? { kind: 'parameter', node, index } : null;
    }
    if (depth >= MAX_BINDING_DEPTH) return null;
    if (ts.isShorthandPropertyAssignment(declaration)) {
      const value = this.names.checker.getShorthandAssignmentValueSymbol(declaration);
      return value ? this.valueOfSymbol(value, depth + 1) : null;
    }
    const value = setValue(declaration);
    return value ? this.valueOf(value, this.names.ownerOf(declaration), depth + 1) : null;
  }

  /** A variable declared in the project, named by where it is declared so imports agree. */
  private bindingOf(declaration: ts.VariableDeclaration, depth: number): ValueRef | null {
    if (!ts.isIdentifier(declaration.name)) return null;
    const moduleId = this.names.moduleOfFile.get(declaration.getSourceFile().fileName);
    if (moduleId === undefined) return null;
    const [line, column] = position(declaration.getSourceFile(), declaration.name);
    const ref: ValueRef = {
      kind: 'binding',
      binding: `${moduleId}#${declaration.name.text}@${line}:${column}`,
    };
    if (declaration.initializer && depth < MAX_BINDING_DEPTH) {
      ref.init = this.valueOf(declaration.initializer, this.names.ownerOf(declaration), depth + 1);
    }
    return ref;
  }

  /** The value of a function's last `return` that says anything. */
  private returnedBy(id: string): ValueRef | null {
    const known = this.returned.get(id);
    if (known !== undefined) return known;
    const fn = this.names.declarationsById.get(id);
    if (!fn || !ts.isFunctionLike(fn)) return null;
    const body = (fn as ts.FunctionLikeDeclaration).body;
    let result: ValueRef | null = null;
    const read = (expression: ts.Expression): void => {
      const value = this.valueOf(expression, id, 1);
      if (value.kind !== 'unknown') result = value;
    };
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression) read(node.expression);
      else ts.forEachChild(node, visit);
    };
    if (body && ts.isBlock(body)) ts.forEachChild(body, visit);
    else if (body) read(body);
    this.returned.set(id, result);
    return result;
  }
}
