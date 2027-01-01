import type { EdgeDraft } from '@clario/core';
import ts from 'typescript';
import { packageNames, unwrap, wrappedFunction } from './extract.ts';
import { Implementations } from './implementations.ts';
import { languageOf } from './languages.ts';
import { MAKERS, Members } from './members.ts';
import type { Project } from './project.ts';
import {
  alternatives,
  calleeName,
  ENDERS,
  importOrigin,
  isConstObject,
  MODULE_INIT,
  position,
  requiredModule,
  tagName,
} from './syntax.ts';

type Confidence = EdgeDraft['confidence'];

export type Target =
  /** `kept` when the name stands for what a package made of the function: `cache(load)`. */
  | { kind: 'project'; id: string; confidence: Confidence; kept?: true }
  | { kind: 'external'; module: string; path: string; confidence: Confidence };

/** What the names in a project stand for: a function of its own, or something from a package. */
export class Names {
  readonly checker: ts.TypeChecker;
  /** The syntax behind each function, by node id. */
  readonly declarationsById = new Map<string, ts.Node>();
  /** Module ids by file name, for the scanned files only. */
  readonly moduleOfFile = new Map<string, string>();
  private readonly typeNames = new Map<ts.Symbol, string>();
  private readonly packages = new WeakMap<ts.SourceFile, ReadonlySet<string>>();
  private readonly implementations: Implementations;
  private readonly members: Members;
  /** Names some getter or setter of the project has; few property reads need a closer look. */
  private readonly accessorNames = new Set<string>();

  constructor(
    private readonly project: Project,
    readonly declarations: ReadonlyMap<ts.Node, string>,
  ) {
    this.checker = project.checker;
    for (const [declaration, id] of declarations) {
      this.declarationsById.set(id, declaration);
      if (ts.isAccessor(declaration)) this.accessorNames.add(declaration.name.getText());
    }
    for (const id of project.ids) this.moduleOfFile.set(project.sourceFile(id).fileName, id);
    const files = () => project.ids.map((id) => project.sourceFile(id));
    this.implementations = new Implementations(this.checker, files);
    this.members = new Members({
      checker: this.checker,
      declarations,
      files,
      packagesOf: (file) => this.packagesOf(file),
    });
  }

  private packagesOf(file: ts.SourceFile): ReadonlySet<string> {
    const packages = this.packages.get(file) ?? packageNames(file);
    this.packages.set(file, packages);
    return packages;
  }

  /** What a callee expression calls: a project function, a package export, or nothing known. */
  resolveCallee(callee: ts.Expression, isNew: boolean, moduleId: string): Target | null {
    const required = requiredModule(callee);
    if (required) {
      const exported = this.requiredSymbol(required);
      const id = exported && this.functionOfSymbol(exported, isNew);
      if (id) return { kind: 'project', id, confidence: 'certain' };
      return this.externalModule(required, callee);
    }
    const inline = this.declarations.get(callee);
    if (inline) return { kind: 'project', id: inline, confidence: 'certain' };
    const nameNode = calleeName(callee);
    if (!nameNode) return null;
    const symbol = this.checker.getSymbolAtLocation(nameNode);
    const id = symbol ? this.functionOfSymbol(symbol, isNew) : null;
    if (id) return { kind: 'project', id, confidence: this.confidenceOf(callee, moduleId) };
    const kept = symbol && !isNew ? this.keptFunction(symbol) : null;
    if (kept && !MAKERS.test(kept.wrapper)) {
      return { kind: 'project', id: kept.id, confidence: 'likely', kept: true };
    }
    return this.externalTarget(callee);
  }

  /**
   * The function behind a name that was given to a wrapper from a package: `load` for
   * `const getUser = cache(load)` written in place. A wrapper of the project is followed through
   * its own code instead, and a function that only imports a file is what `lazy` waits for. One
   * given by its name counts as well: `const later = debounce(save)`, `const Page = observer(View)`.
   */
  private keptFunction(symbol: ts.Symbol): { id: string; wrapper: string } | null {
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    const declaration = resolved.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) {
      return null;
    }
    const value = unwrap(declaration.initializer);
    if (!ts.isCallExpression(value) || ENDERS.test(resolved.name)) return null;
    const wrapper = unwrap(value.expression);
    const name = calleeName(wrapper);
    if (!name || this.externalTarget(wrapper)?.kind !== 'external') return null;
    const file = declaration.getSourceFile();
    const fn = wrappedFunction(value, this.packagesOf(file))?.fn;
    const [first] = value.arguments;
    const id = fn
      ? !loadsOnly(fn) && this.declarations.get(fn)
      : first && this.functionTarget(first);
    return id ? { id, wrapper: name.getText(file) } : null;
  }

  /**
   * Where a call leads when its name alone doesn't say: the function its type was inferred from,
   * the one held by the object it is taken from, the classes that implement a declared method, or the package that made the object.
   */
  indirectTargets(callee: ts.Expression, isNew: boolean): Target[] {
    if (isNew) return [];
    const picked = this.choices(callee, (part) => this.functionTarget(part));
    if (picked.length > 0) return oneOf(picked);
    const isResult = ts.isCallExpression(callee);
    if (!calleeName(callee) && !isResult) return [];
    const declared = this.checker
      .getTypeAtLocation(callee)
      .getCallSignatures()
      .flatMap((signature) => signature.declaration ?? []);
    for (const declaration of declared) {
      const id = this.declarations.get(declaration);
      if (id) return [{ kind: 'project', id, confidence: 'likely' }];
    }
    // What a package gives back is its own, whatever function it was given.
    if (isResult) return [];
    const held = this.members.functionBehind(callee);
    if (held) return [{ kind: 'project', id: held, confidence: 'likely' }];
    const name = calleeName(callee);
    const members = name ? (this.checker.getSymbolAtLocation(name)?.declarations ?? []) : [];
    const ids = new Set(
      [...members, ...declared].flatMap((member) =>
        this.implementations
          .of(member as ts.Declaration)
          .flatMap((item) => this.functionOfDeclaration(item, false) ?? []),
      ),
    );
    if (ids.size > 0) return oneOf([...ids]);
    const made = this.instanceTarget(callee);
    return made ? [made] : [];
  }

  /**
   * The functions behind `(ready ? save : skip)()`, also when the choice is kept in a variable.
   * Empty when nothing is chosen between.
   */
  private choices(
    expression: ts.Expression,
    find: (part: ts.Expression) => string | null,
  ): string[] {
    const kept = ts.isIdentifier(expression)
      ? this.checker.getSymbolAtLocation(expression)?.valueDeclaration
      : undefined;
    const value =
      kept && ts.isVariableDeclaration(kept) && ts.isIdentifier(kept.name)
        ? kept.initializer
        : expression;
    const parts = value ? alternatives(value) : [];
    return parts.length > 1 ? [...new Set(parts.flatMap((part) => find(part) ?? []))] : [];
  }

  /**
   * Methods that replace the one a call names, in the classes below the type it is made on. Left
   * out when the object is seen being made, since its class is known then.
   */
  replacements(callee: ts.Expression): string[] {
    if (!ts.isPropertyAccessExpression(callee)) return [];
    const receiver = unwrap(callee.expression);
    if (receiver.kind === ts.SyntaxKind.SuperKeyword || this.isMadeHere(receiver)) return [];
    const type = this.checker.getTypeAtLocation(receiver).getSymbol();
    if (!type || !(type.flags & ts.SymbolFlags.Class)) return [];
    return this.implementations
      .under(type, callee.name.text)
      .flatMap((member) => this.functionOfDeclaration(member, false) ?? []);
  }

  private isMadeHere(receiver: ts.Expression): boolean {
    if (ts.isNewExpression(receiver)) return true;
    const name = calleeName(receiver);
    const symbol = name && this.checker.getSymbolAtLocation(name);
    if (!symbol) return false;
    const { valueDeclaration: made } =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    // The class itself, for a static method, is as sure as an object of it.
    if (made && ts.isClassLike(made)) return true;
    const value =
      made && (ts.isVariableDeclaration(made) || ts.isPropertyDeclaration(made))
        ? made.initializer
        : undefined;
    return value !== undefined && ts.isNewExpression(unwrap(value));
  }

  /** The getter a property read runs, and the setter a write runs; both for `count += 1`. */
  accessors(access: ts.PropertyAccessExpression, moduleId: string): Target[] {
    if (!this.accessorNames.has(access.name.text)) return [];
    const declared = this.checker.getSymbolAtLocation(access.name)?.declarations ?? [];
    const { reads, writes } = useOf(access);
    return declared.flatMap((item): Target[] => {
      const isRun = ts.isGetAccessor(item) ? reads : ts.isSetAccessor(item) && writes;
      const id = isRun ? this.declarations.get(item) : undefined;
      return id ? [{ kind: 'project', id, confidence: this.confidenceOf(access, moduleId) }] : [];
    });
  }

  /** A function given as a value: an inline function or a name that refers to one. */
  functionTarget(expression: ts.Expression): string | null {
    const value = unwrap(expression);
    const inline = this.declarations.get(value);
    if (inline) return inline;
    const nameNode = calleeName(value);
    if (!nameNode) return null;
    const symbol = this.checker.getSymbolAtLocation(nameNode);
    return symbol ? this.functionOfSymbol(symbol, false) : null;
  }

  /** The node id of the function a symbol stands for, following imports and object shorthand. */
  functionOfSymbol(symbol: ts.Symbol, isNew: boolean): string | null {
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    for (const declaration of resolved.declarations ?? []) {
      const id = this.functionOfDeclaration(declaration, isNew);
      if (id) return id;
    }
    return null;
  }

  /** The function behind a name, also one a wrapper was given or taken out of an object. */
  functionNamed(symbol: ts.Symbol): string | null {
    const direct = this.functionOfSymbol(symbol, false);
    if (direct) return direct;
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    const declaration = resolved.valueDeclaration;
    if (!declaration || !this.moduleOfFile.has(declaration.getSourceFile().fileName)) return null;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
      const value = unwrap(declaration.initializer);
      const kept = ts.isCallExpression(value)
        ? wrappedFunction(value, this.packagesOf(declaration.getSourceFile()))?.fn
        : undefined;
      const id = kept && !loadsOnly(kept) ? this.declarations.get(kept) : undefined;
      if (id !== undefined) return id;
    }
    const held = this.members.functionNamed(resolved);
    if (held) return held;
    for (const { declaration: made } of this.checker
      .getTypeOfSymbol(resolved)
      .getCallSignatures()) {
      const id = made && this.declarations.get(made);
      if (id) return id;
    }
    return null;
  }

  private functionOfDeclaration(declaration: ts.Node, isNew: boolean): string | null {
    const direct = this.declarations.get(declaration);
    if (direct) return direct;
    // A namespace import or `require` of a whole module resolves to the module itself.
    if (ts.isSourceFile(declaration)) return null;
    if (
      (ts.isVariableDeclaration(declaration) ||
        ts.isPropertyDeclaration(declaration) ||
        ts.isPropertyAssignment(declaration)) &&
      declaration.initializer
    ) {
      return this.declarations.get(unwrap(declaration.initializer)) ?? null;
    }
    if (ts.isShorthandPropertyAssignment(declaration)) {
      const value = this.checker.getShorthandAssignmentValueSymbol(declaration);
      return value ? this.functionOfSymbol(value, isNew) : null;
    }
    if (ts.isExportAssignment(declaration)) {
      return this.declarations.get(unwrap(declaration.expression)) ?? null;
    }
    const assignment = ts.isBinaryExpression(declaration)
      ? declaration
      : ts.isBinaryExpression(declaration.parent) && declaration.parent.left === declaration
        ? declaration.parent
        : null;
    if (assignment && assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      return this.declarations.get(unwrap(assignment.right)) ?? null;
    }
    if (ts.isClassLike(declaration)) {
      const init = declaration.members.find(ts.isConstructorDeclaration);
      return init ? (this.declarations.get(init) ?? null) : null;
    }
    return null;
  }

  /** Calls into a package: `bcrypt.compare` from `import bcrypt from 'bcrypt'` is `pkg:bcrypt#compare`. */
  externalTarget(callee: ts.Expression): Target | null {
    const chain: string[] = [];
    let root = callee;
    while (ts.isPropertyAccessExpression(root)) {
      chain.unshift(root.name.text);
      root = unwrap(root.expression);
    }
    // `require('express').Router()` takes the package where it uses it.
    const required = requiredModule(root);
    if (required) return this.externalModule(required, root, chain);
    if (!ts.isIdentifier(root)) return null;
    const symbol = this.checker.getSymbolAtLocation(root);
    const origin = symbol ? importOrigin(symbol) : null;
    if (!origin) return null;
    const module = this.project.resolveSpecifier(origin.specifier, root.getSourceFile().fileName);
    if (!module.startsWith('pkg:') && !module.startsWith('unresolved:')) return null;
    const path = origin.name === 'default' || origin.name === '*' ? chain : [origin.name, ...chain];
    return {
      kind: 'external',
      module,
      path: path.length > 0 ? path.join('.') : 'default',
      confidence: 'certain',
    };
  }

  /** `require('express')()`: the package itself is called. */
  private externalModule(
    specifier: ts.StringLiteralLike,
    from: ts.Node,
    chain: readonly string[] = [],
  ): Target | null {
    const module = this.project.resolveSpecifier(specifier.text, from.getSourceFile().fileName);
    if (!module.startsWith('pkg:') && !module.startsWith('unresolved:')) return null;
    return { kind: 'external', module, path: chain.join('.') || 'default', confidence: 'certain' };
  }

  /** What `require('./routes')` gives: the file's `module.exports`. */
  requiredSymbol(specifier: ts.Expression): ts.Symbol | null {
    const file = this.checker.getSymbolAtLocation(specifier);
    return file?.exports?.get(ts.InternalSymbolName.ExportEquals) ?? null;
  }

  /**
   * A call to something the project declares, whose code still wasn't found. Built-ins and values
   * of unknown type are left out: there is nothing to say about them. So are plain parameters,
   * which the callers that pass a function already account for.
   */
  isLostCall(callee: ts.Expression): boolean {
    const name = calleeName(callee);
    const symbol = name ? this.checker.getSymbolAtLocation(name) : undefined;
    if (!symbol || symbol.flags & (ts.SymbolFlags.Alias | ts.SymbolFlags.Class)) return false;
    const declaration = symbol.declarations?.[0];
    if (!declaration || ts.isParameter(declaration)) return false;
    if (!this.moduleOfFile.has(declaration.getSourceFile().fileName)) return false;
    if (ts.isIdentifier(callee)) {
      const variable = this.variableOf(callee);
      if (variable && this.makerOf(variable)) return false;
    }
    return true;
  }

  /**
   * The components a tag may draw when its name is not one of them: each side of `const Shown =
   * ready ? Page : Wait`, `Page` of `const Shown = Page`, or what `withTheme(Page)` gives back.
   */
  componentsBehind(tag: ts.JsxTagNameExpression): string[] {
    const name = tagName(tag);
    if (!name) return [];
    const picked = this.choices(name, (part) => this.componentNamed(part));
    if (picked.length > 0) return picked;
    const made = ts.isIdentifier(name) ? this.variableOf(name) : null;
    const value = made && ts.isIdentifier(made.name) && made.initializer;
    if (!value || !(ts.isIdentifier(unwrap(value)) || ts.isCallExpression(unwrap(value))))
      return [];
    return this.drawnByType(name).slice(0, 1);
  }

  /** The functions of the project the type of a name was inferred from. */
  private drawnByType(name: ts.Expression): string[] {
    const type = this.checker.getTypeAtLocation(name);
    const signatures = (type.isUnion() ? type.types : [type]).flatMap((t) => t.getCallSignatures());
    return signatures.flatMap(
      ({ declaration }) => (declaration && this.declarations.get(declaration)) ?? [],
    );
  }

  /**
   * Whether a tag draws a component of the project nobody can tell: one picked by a key, or out of
   * a list. One from a package has no code to miss, and a prop is known where it is given.
   */
  isLostComponent(tag: ts.JsxTagNameExpression): boolean {
    const name = tagName(tag);
    if (!name) return false;
    if (this.drawnByType(name).length > 0) return true;
    const kept = this.checker.getSymbolAtLocation(name)?.valueDeclaration;
    const picked =
      kept && ts.isVariableDeclaration(kept) && kept.initializer && unwrap(kept.initializer);
    if (!picked || !ts.isElementAccessExpression(picked)) return false;
    const table = unwrap(picked.expression);
    const value = ts.isIdentifier(table) ? this.variableOf(table)?.initializer : undefined;
    const object = value && unwrap(value);
    return (
      object !== undefined &&
      ts.isObjectLiteralExpression(object) &&
      object.properties.some(
        (property) =>
          (ts.isPropertyAssignment(property) &&
            this.componentNamed(property.initializer) !== null) ||
          this.functionOfDeclaration(property, false) !== null,
      )
    );
  }

  /** The function a tag renders: the component itself, or the `render` of a class. */
  componentOf(tag: ts.JsxTagNameExpression): string | null {
    const name = tagName(tag);
    return name && this.componentNamed(name);
  }

  private componentNamed(expression: ts.Expression): string | null {
    const name = calleeName(unwrap(expression));
    const symbol = name && this.checker.getSymbolAtLocation(name);
    if (!symbol) return null;
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    const made = resolved.declarations?.find(ts.isClassLike);
    if (!made) {
      return this.functionOfSymbol(resolved, false) ?? this.keptFunction(resolved)?.id ?? null;
    }
    const render = made.members.find(
      (member) => member.name && ts.isIdentifier(member.name) && member.name.text === 'render',
    );
    return render ? this.functionOfDeclaration(render, false) : null;
  }

  /**
   * The prop an expression reads, when it is one of a component's: `props.onSave`, or `onSave`
   * taken apart in the parameters or from `props` in the body.
   */
  propOf(expression: ts.Expression): { component: string; prop: string } | null {
    if (ts.isPropertyAccessExpression(expression)) {
      const component = this.componentGiven(unwrap(expression.expression));
      return component ? { component, prop: expression.name.text } : null;
    }
    if (!ts.isIdentifier(expression)) return null;
    const declaration = this.checker.getSymbolAtLocation(expression)?.valueDeclaration;
    if (!declaration || !ts.isBindingElement(declaration)) return null;
    const pattern = declaration.parent;
    const key = declaration.propertyName ?? declaration.name;
    if (
      declaration.dotDotDotToken ||
      !ts.isObjectBindingPattern(pattern) ||
      !ts.isIdentifier(key)
    ) {
      return null;
    }
    const holder = pattern.parent;
    const component = ts.isParameter(holder)
      ? this.functionGiven(holder)
      : ts.isVariableDeclaration(holder) && holder.initializer
        ? this.componentGiven(unwrap(holder.initializer))
        : null;
    return component ? { component, prop: key.text } : null;
  }

  /** The function `props` is the first parameter of. */
  private componentGiven(expression: ts.Expression): string | null {
    if (!ts.isIdentifier(expression)) return null;
    const declaration = this.checker.getSymbolAtLocation(expression)?.valueDeclaration;
    return declaration && ts.isParameter(declaration) ? this.functionGiven(declaration) : null;
  }

  private functionGiven(parameter: ts.ParameterDeclaration): string | null {
    const fn = parameter.parent;
    return fn.parameters[0] === parameter ? (this.declarations.get(fn) ?? null) : null;
  }

  /** The declared type of an expression, named by where it is declared so files agree. */
  typeOf(expression: ts.Expression): string | null {
    const symbol = this.checker.getTypeAtLocation(expression).getSymbol();
    if (!symbol) return null;
    const known = this.typeNames.get(symbol);
    if (known !== undefined) return known;
    const declaration = symbol.declarations?.[0];
    const file = declaration?.getSourceFile();
    const place = file ? (this.moduleOfFile.get(file.fileName) ?? file.fileName) : '';
    const at = file && declaration ? position(file, declaration).join(':') : '';
    const name = `${place}#${symbol.name}@${at}`;
    this.typeNames.set(symbol, name);
    return name;
  }

  /** The node whose code contains a syntax node: the nearest declared function, or `<module>`. */
  ownerOf(node: ts.Node): string {
    for (let current = node.parent; current; current = current.parent) {
      const declared = this.declarations.get(current);
      if (declared) return declared;
    }
    return `${this.moduleOf(node)}#${MODULE_INIT}`;
  }

  moduleOf(node: ts.Node): string {
    return this.moduleOfFile.get(node.getSourceFile().fileName) as string;
  }

  /**
   * `prisma.user.findMany()` on `const prisma = new PrismaClient()` is
   * `pkg:@prisma/client#PrismaClient.user.findMany`.
   */
  private instanceTarget(callee: ts.Expression): Target | null {
    const chain: string[] = [];
    let root = callee;
    while (ts.isPropertyAccessExpression(root)) {
      chain.unshift(root.name.text);
      root = unwrap(root.expression);
    }
    if (!ts.isIdentifier(root) || chain.length === 0) return null;
    const declaration = this.variableOf(root);
    const maker =
      declaration && ts.isIdentifier(declaration.name) ? this.makerOf(declaration) : null;
    if (maker?.kind !== 'external') return null;
    const path = maker.path === 'default' ? chain : [maker.path, ...chain];
    return { ...maker, path: path.join('.'), confidence: 'likely' };
  }

  private variableOf(identifier: ts.Identifier): ts.VariableDeclaration | null {
    const symbol = this.checker.getSymbolAtLocation(identifier);
    const resolved =
      symbol && symbol.flags & ts.SymbolFlags.Alias
        ? this.checker.getAliasedSymbol(symbol)
        : symbol;
    let declaration: ts.Node | undefined = resolved?.valueDeclaration;
    while (
      declaration &&
      (ts.isBindingElement(declaration) ||
        ts.isObjectBindingPattern(declaration) ||
        ts.isArrayBindingPattern(declaration))
    ) {
      declaration = declaration.parent;
    }
    return declaration && ts.isVariableDeclaration(declaration) ? declaration : null;
  }

  /** The package call that made a variable's value: `express()`, `new Client()`, `await connect()`. */
  private makerOf(declaration: ts.VariableDeclaration): Target | null {
    let value = declaration.initializer && unwrap(declaration.initializer);
    if (value && ts.isAwaitExpression(value)) value = unwrap(value.expression);
    if (!value || !(ts.isCallExpression(value) || ts.isNewExpression(value))) return null;
    return this.externalTarget(unwrap(value.expression));
  }

  /**
   * Plain names, `this.x` and members of an import are what they say. A method
   * found through an inferred receiver type is only likely in JavaScript, where
   * nothing declares that type.
   */
  private confidenceOf(callee: ts.Expression, moduleId: string): Confidence {
    if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) {
      return 'certain';
    }
    const receiver = unwrap(callee.expression);
    if (
      receiver.kind === ts.SyntaxKind.ThisKeyword ||
      receiver.kind === ts.SyntaxKind.SuperKeyword
    ) {
      return 'certain';
    }
    if (ts.isIdentifier(receiver)) {
      const symbol = this.checker.getSymbolAtLocation(receiver);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
        const target = this.checker.getAliasedSymbol(symbol);
        if (!(target.flags & ts.SymbolFlags.Variable)) return 'certain';
      }
      if (symbol && symbol.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.ValueModule)) {
        return 'certain';
      }
      if (symbol && isConstObject(symbol.valueDeclaration)) return 'certain';
    }
    return languageOf(moduleId) === 'typescript' ? 'certain' : 'likely';
  }
}

/** One function is likely; of several, only one runs. */
const oneOf = (ids: readonly string[]): Target[] =>
  ids.map((id) => ({ kind: 'project', id, confidence: ids.length === 1 ? 'likely' : 'guess' }));

/** Whether a property is read, written, or both: `count += 1`, `count++`. */
function useOf(access: ts.PropertyAccessExpression): { reads: boolean; writes: boolean } {
  const { parent } = access;
  if (ts.isBinaryExpression(parent) && parent.left === access) {
    const { kind } = parent.operatorToken;
    if (kind === ts.SyntaxKind.EqualsToken) return { reads: false, writes: true };
    const writes = kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
    return { reads: true, writes };
  }
  const steps = ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent);
  const writes =
    steps &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken ||
      parent.operator === ts.SyntaxKind.MinusMinusToken);
  return { reads: true, writes };
}

/** `() => import('./page')`, and with `.then(…)` after it. */
function loadsOnly(fn: ts.ArrowFunction | ts.FunctionExpression): boolean {
  let value: ts.Node = fn.body;
  while (ts.isCallExpression(value) || ts.isPropertyAccessExpression(value)) {
    value = value.expression;
  }
  return value.kind === ts.SyntaxKind.ImportKeyword;
}
