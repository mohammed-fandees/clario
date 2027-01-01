import type { CallSite, ValueRef } from '@clario/core';
import ts from 'typescript';
import { calleeLabel, unwrap } from './extract.ts';
import { fromRow, loopRows } from './loops.ts';
import type { Names } from './names.ts';
import {
  alternatives,
  calleeName,
  importedBy,
  position,
  requiredModule,
  setValue,
  shorten,
  tagName,
} from './syntax.ts';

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
    site.args = (call.arguments ?? []).map((arg) => this.argumentOf(arg, owner));
    if (ts.isPropertyAccessExpression(callee)) site.method = callee.name.text;
    const target = this.names.resolveCallee(callee, isNew, moduleId);
    if (target) {
      site.target = target.kind === 'project' ? target.id : `${target.module}#${target.path}`;
    }
    const isDirect = target && !(target.kind === 'project' && target.kept);
    if (!isDirect && ts.isIdentifier(callee)) site.callable = this.valueOf(callee, owner, 0);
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
   * A call made for each item of a literal list, with the names the loop gives an item replaced by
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
        const item = fromRow(row, value);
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

  /** `app.get('/a', ...guards, list)`: a list that is spread stands where its items go. */
  private argumentOf(arg: ts.Expression, owner: string): ValueRef {
    return this.valueOf(ts.isSpreadElement(arg) ? arg.expression : arg, owner, 0);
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
    if (ts.isObjectLiteralExpression(value)) return this.objectOf(value, owner, depth);
    const element = markupIn(value);
    if (element) return { kind: 'call', site: this.describeElement(element, owner) };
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
    if (fn) {
      const loads = this.loadedBy(value, depth);
      const given = ts.isFunctionLike(value) ? this.returnedBy(fn) : null;
      return {
        kind: 'function',
        node: fn,
        ...(loads ?? {}),
        ...(given?.kind === 'function' ? { returns: given.node } : {}),
        ...(given?.kind === 'object' ? { gives: given } : {}),
      };
    }
    const name = calleeName(value);
    const symbol = name && this.names.checker.getSymbolAtLocation(name);
    const named = symbol && this.valueOfSymbol(symbol, depth);
    if (named) return named;
    const external = this.names.externalTarget(value);
    if (external?.kind === 'external') {
      return { kind: 'package', target: `${external.module}#${external.path}` };
    }
    const held = symbol && ts.isIdentifier(value) ? this.names.functionNamed(symbol) : null;
    if (held) return { kind: 'function', node: held };
    return { kind: 'unknown', text: shorten(value.getText()) };
  }

  /** What stands between a tag and its end, without the text. */
  private childrenOf(element: ts.JsxOpeningLikeElement, owner: string): ValueRef[] {
    const whole = element.parent;
    // The parent of a tag that closes itself is the element around it.
    if (!ts.isJsxOpeningElement(element) || !ts.isJsxElement(whole)) return [];
    const read = (children: readonly ts.JsxChild[]): ValueRef[] =>
      children.flatMap((child): ValueRef[] => {
        if (ts.isJsxText(child)) return [];
        if (ts.isJsxFragment(child)) return read(child.children);
        if (!ts.isJsxExpression(child)) return [this.valueOf(child, owner, 0)];
        // `{isOn && <Route />}` holds a route, whatever it takes to show it.
        return child.expression
          ? alternatives(child.expression).map((part) => this.valueOf(part, owner, 0))
          : [];
      });
    return read(whole.children);
  }

  /**
   * The export `() => import('./page')` gives: the default one, or the one picked by
   * `.then((m) => m.Page)` or `.then((m) => ({ default: m.Page }))`. Kept whole, the file as well.
   */
  private loadedBy(
    value: ts.Expression,
    depth: number,
  ): { loads?: ValueRef; file?: string } | null {
    if (depth >= MAX_BINDING_DEPTH || !ts.isArrowFunction(value)) return null;
    const found = importedBy(value);
    const file = found && this.names.checker.getSymbolAtLocation(found.specifier);
    if (!file) return null;
    const source = file.valueDeclaration?.getSourceFile().fileName;
    const id = source === undefined ? undefined : this.names.moduleOfFile.get(source);
    const whole = found.name === 'default' && id !== undefined ? { file: id } : {};
    const symbol = this.names.checker
      .getExportsOfModule(file)
      .find((item) => item.name === found.name);
    if (!symbol) return whole;
    const node = this.names.functionOfSymbol(symbol, false);
    const loads: ValueRef | null = node
      ? { kind: 'function', node }
      : this.valueOfSymbol(symbol, depth + 1);
    return loads ? { ...whole, loads } : whole;
  }

  private objectOf(value: ts.ObjectLiteralExpression, owner: string, depth: number): ValueRef {
    const props: Record<string, ValueRef> = {};
    if (depth >= MAX_BINDING_DEPTH) return { kind: 'object', props };
    for (const property of value.properties) {
      const name = property.name && propertyName(property.name);
      if (name === undefined) continue;
      if (ts.isPropertyAssignment(property)) {
        props[name] = this.valueOf(property.initializer, owner, depth + 1);
      } else if (ts.isShorthandPropertyAssignment(property)) {
        const symbol = this.names.checker.getShorthandAssignmentValueSymbol(property);
        const fn = symbol && this.names.functionOfSymbol(symbol, false);
        const named = symbol && this.valueOfSymbol(symbol, depth + 1);
        const held = fn ?? (symbol && !named ? this.names.functionNamed(symbol) : null);
        props[name] = held
          ? { kind: 'function', node: held }
          : (named ?? { kind: 'unknown', text: name });
      } else {
        const node = this.names.declarations.get(property);
        if (node) props[name] = { kind: 'function', node };
      }
    }
    return { kind: 'object', props };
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

  /** An element as a fact: a call to its component with one object of props. */
  describeElement(element: ts.JsxOpeningLikeElement, owner: string): CallSite {
    const cached = this.sites.get(element);
    if (cached) return cached;
    const site: CallSite = {
      module: this.names.moduleOf(element),
      owner,
      callee: `<${element.tagName.getText()}>`,
      element: true,
      args: [],
      at: position(element.getSourceFile(), element),
    };
    this.sites.set(element, site);
    this.describing.add(site);
    const props: Record<string, ValueRef> = {};
    for (const attribute of element.attributes.properties) {
      if (!ts.isJsxAttribute(attribute)) continue;
      const { initializer } = attribute;
      const value =
        initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
      if (value) props[attribute.name.getText()] = this.valueOf(value, owner, 0);
    }
    const children = this.childrenOf(element, owner);
    if (children.length > 0) props.children = { kind: 'list', items: children };
    site.args = [{ kind: 'object', props }];
    const tag = tagName(element.tagName);
    const component = this.names.componentOf(element.tagName);
    const external = tag && !component ? this.names.externalTarget(tag) : null;
    if (component) site.target = component;
    else if (external?.kind === 'external') site.target = `${external.module}#${external.path}`;
    else if (tag) site.callable = this.valueOf(tag, owner, 0);
    this.describing.delete(site);
    return site;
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

/** The element an expression is, when it is markup. */
function markupIn(value: ts.Expression): ts.JsxOpeningLikeElement | null {
  if (ts.isJsxElement(value)) return value.openingElement;
  return ts.isJsxSelfClosingElement(value) ? value : null;
}

function propertyName(name: ts.PropertyName): string | undefined {
  return ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined;
}
