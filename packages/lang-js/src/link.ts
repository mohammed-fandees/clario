import type {
  AnalysisResult,
  CallSite,
  EdgeDraft,
  LanguageAdapter,
  ProjectInput,
  ValueRef,
} from '@clario/core';
import type { CgraphNode } from '@clario/schema';
import ts from 'typescript';
import { calleeLabel, collectNodes, unwrap } from './extract.ts';
import { isStackOverflow, TOO_DEEP } from './guard.ts';
import { languageOf, SCRIPT_KINDS } from './languages.ts';
import { loopRows } from './loops.ts';
import { isProgram } from './programs.ts';
import { createProject, type Project } from './project.ts';
import { moduleLinks } from './resolve.ts';

type Confidence = EdgeDraft['confidence'];
type Position = [number, number];

const MODULE_INIT = '<module>';
const DYNAMIC = '<dynamic>';
const MAX_ARG_LENGTH = 40;
/** How many variable initializers deep a value is followed; enough for `const app = express()`. */
const MAX_BINDING_DEPTH = 3;

const PROMISE_HANDLERS = new Set(['then', 'catch', 'finally']);
const EMIT_METHODS = new Set(['emit']);
const LISTEN_METHODS = new Set(['on', 'once', 'addListener', 'prependListener']);

type Target =
  | { kind: 'project'; id: string; confidence: Confidence }
  | { kind: 'external'; module: string; path: string };

interface Emit {
  owner: string;
  event: string;
  at: Position;
  receiver: ts.Symbol | undefined;
}

interface Listener {
  event: string;
  handler: string;
  receiver: ts.Symbol | undefined;
}

/**
 * Analyzes a JavaScript/TypeScript project: modules with their imports and
 * exports, every function as a node, and the calls between them as edges.
 */
export function analyzeProject(input: ProjectInput): AnalysisResult {
  const project = createProject(input);
  const nodes: CgraphNode[] = [];
  const declarations = new Map<ts.Node, string>();
  // The depth check in createProject keeps deep files out; this catches whatever it missed.
  const skipped = new Set<string>();
  const guarded = (id: string, work: () => void): void => {
    if (skipped.has(id)) return;
    try {
      work();
    } catch (error) {
      if (!isStackOverflow(error)) throw error;
      skipped.add(id);
      input.onSkip?.(id, TOO_DEEP);
    }
  };
  for (const id of project.ids) {
    guarded(id, () => {
      const collected = collectNodes(project.sourceFile(id), id);
      nodes.push(...collected.nodes);
      for (const [declaration, nodeId] of collected.declarations) {
        declarations.set(declaration, nodeId);
      }
    });
  }

  const linker = new Linker(project, nodes, declarations);
  for (const id of project.ids) guarded(id, () => linker.linkFile(id));
  const linked = linker.finish();

  return {
    modules: moduleLinks(project),
    nodes: [...nodes, ...linked.nodes],
    edges: linked.edges,
    calls: linked.calls,
    programs: project.ids.filter((id) => isProgram(project.sourceFile(id))),
  };
}

export const jsAdapter: LanguageAdapter = {
  id: 'js',
  extensions: Object.keys(SCRIPT_KINDS),
  analyze: analyzeProject,
};

class Linker {
  private readonly checker: ts.TypeChecker;
  private readonly nodesById: Map<string, CgraphNode>;
  private readonly declarationsById = new Map<string, ts.Node>();
  private readonly extraNodes = new Map<string, CgraphNode>();
  private readonly edges = new Map<string, EdgeDraft>();
  private readonly invokedParams = new Map<string, Map<number, Position>>();
  private readonly emits: Emit[] = [];
  private readonly listeners: Listener[] = [];
  private readonly calls: CallSite[] = [];
  private readonly sites = new Map<ts.Node, CallSite>();
  private readonly moduleOfFile = new Map<string, string>();

  constructor(
    private readonly project: Project,
    nodes: CgraphNode[],
    private readonly declarations: Map<ts.Node, string>,
  ) {
    this.checker = project.checker;
    this.nodesById = new Map(nodes.map((node) => [node.id, node]));
    for (const [declaration, id] of declarations) this.declarationsById.set(id, declaration);
    for (const id of project.ids) this.moduleOfFile.set(project.sourceFile(id).fileName, id);
  }

  linkFile(id: string): void {
    const sourceFile = this.project.sourceFile(id);
    const moduleOwner = (): string => this.moduleInit(sourceFile, id);
    const visit = (node: ts.Node, owner: () => string): void => {
      const declared = this.declarations.get(node);
      const current = declared ? () => declared : owner;
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        this.linkCall(node, sourceFile, id, current);
      }
      ts.forEachChild(node, (child) => visit(child, current));
    };
    ts.forEachChild(sourceFile, (child) => visit(child, moduleOwner));
  }

  finish(): { nodes: CgraphNode[]; edges: EdgeDraft[]; calls: CallSite[] } {
    for (const emit of this.emits) {
      for (const listener of this.listeners) {
        if (listener.event !== emit.event) continue;
        const bothKnown = emit.receiver !== undefined && listener.receiver !== undefined;
        if (bothKnown && emit.receiver !== listener.receiver) continue;
        this.addEdge({
          from: emit.owner,
          to: listener.handler,
          kind: 'event',
          at: emit.at,
          via: emit.event,
          confidence: bothKnown ? 'likely' : 'guess',
        });
      }
    }
    const calls = [...this.calls].sort(
      (a, b) =>
        compare(a.module, b.module) || compare(a.at[0], b.at[0]) || compare(a.at[1], b.at[1]),
    );
    return { nodes: [...this.extraNodes.values()], edges: [...this.edges.values()], calls };
  }

  private linkCall(
    call: ts.CallExpression | ts.NewExpression,
    sourceFile: ts.SourceFile,
    moduleId: string,
    owner: () => string,
  ): void {
    const callee = unwrap(call.expression);
    const args = call.arguments ?? ts.factory.createNodeArray<ts.Expression>();
    const at = position(sourceFile, call);
    this.calls.push(this.describeCall(call, owner()), ...this.expandLoopCall(call, owner()));

    if (ts.isCallExpression(call) && isComputedLoad(call)) {
      this.addDynamic(owner(), moduleId, at);
      return;
    }
    if (
      ts.isElementAccessExpression(callee) &&
      !ts.isStringLiteralLike(callee.argumentExpression)
    ) {
      this.addDynamic(owner(), moduleId, at);
      return;
    }

    if (
      ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(callee) &&
      PROMISE_HANDLERS.has(callee.name.text)
    ) {
      const handlerAt = position(sourceFile, callee.name);
      for (const arg of args) {
        const handler = this.functionTarget(arg);
        if (handler) {
          this.addEdge({
            from: owner(),
            to: handler,
            kind: 'then',
            at: handlerAt,
            confidence: 'certain',
          });
        }
      }
      return;
    }

    const target = this.resolveCallee(callee, ts.isNewExpression(call), moduleId);
    if (target) {
      const to = target.kind === 'project' ? target.id : this.external(target);
      const params = target.kind === 'project' ? this.nodesById.get(target.id)?.params : undefined;
      const edge: EdgeDraft & { at: Position } = {
        from: owner(),
        to,
        kind: ts.isNewExpression(call) ? 'new' : 'call',
        at,
        confidence: target.kind === 'project' ? target.confidence : 'certain',
      };
      if (isAwaited(call)) edge.await = true;
      if (args.length > 0) edge.args = args.map((arg, i) => argument(arg, i, params, sourceFile));
      this.addEdge(edge);
    }

    for (const [index, arg] of args.entries()) {
      const passed = this.functionTarget(arg);
      if (!passed) continue;
      this.addEdge({
        from: owner(),
        to: passed,
        kind: 'passes',
        at: position(sourceFile, arg),
        confidence: 'certain',
      });
      const invokedAt =
        target?.kind === 'project' ? this.invocations(target.id).get(index) : undefined;
      if (target?.kind === 'project' && invokedAt) {
        this.addEdge({
          from: target.id,
          to: passed,
          kind: 'invokes',
          at: invokedAt,
          confidence: 'likely',
        });
      }
    }

    this.recordEvent(call, callee, args, owner, at);
  }

  /**
   * A call made from a `forEach` over a literal list, with the callback's parameters replaced by
   * what each row holds: `routes.forEach(([method, path, handler]) => app[method](path, handler))`
   * is one `app.get(...)`-like fact per row. Detectors see them as separate calls.
   */
  private expandLoopCall(call: ts.CallExpression | ts.NewExpression, owner: string): CallSite[] {
    if (!ts.isCallExpression(call)) return [];
    const rows = loopRows(call, (identifier) => {
      const declaration = this.checker.getSymbolAtLocation(identifier)?.valueDeclaration;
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

  /** A call as a language-neutral fact, for entry detectors. */
  private describeCall(call: ts.CallExpression | ts.NewExpression, owner: string): CallSite {
    const cached = this.sites.get(call);
    if (cached) return cached;
    const sourceFile = call.getSourceFile();
    const moduleId = this.moduleOf(call);
    const callee = unwrap(call.expression);
    const isNew = ts.isNewExpression(call);
    const site: CallSite = {
      module: moduleId,
      owner,
      callee: `${isNew ? 'new ' : ''}${calleeLabel(callee)}`,
      args: (call.arguments ?? []).map((arg) => this.valueOf(arg, owner, 0)),
      at: position(sourceFile, call),
    };
    if (ts.isPropertyAccessExpression(callee)) site.method = callee.name.text;
    const target = this.resolveCallee(callee, isNew, moduleId);
    if (target) {
      site.target = target.kind === 'project' ? target.id : `${target.module}#${target.path}`;
    }
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
      site.receiver = this.valueOf(callee.expression, owner, 0);
    }
    this.sites.set(call, site);
    return site;
  }

  private valueOf(expression: ts.Expression, owner: string, depth: number): ValueRef {
    const value = unwrap(expression);
    if (ts.isStringLiteralLike(value)) return { kind: 'string', value: value.text };
    if (ts.isCallExpression(value) || ts.isNewExpression(value)) {
      return { kind: 'call', site: this.describeCall(value, owner) };
    }
    const fn = this.functionTarget(value);
    if (fn) return { kind: 'function', node: fn };
    if (ts.isIdentifier(value)) {
      const binding = this.bindingOf(value, depth);
      if (binding) return binding;
    }
    const external = this.externalTarget(value);
    if (external?.kind === 'external') {
      return { kind: 'package', target: `${external.module}#${external.path}` };
    }
    return { kind: 'unknown', text: shorten(value.getText()) };
  }

  /** A variable declared in the project, named by where it is declared so imports agree. */
  private bindingOf(identifier: ts.Identifier, depth: number): ValueRef | null {
    const symbol = this.checker.getSymbolAtLocation(identifier);
    const resolved =
      symbol && symbol.flags & ts.SymbolFlags.Alias
        ? this.checker.getAliasedSymbol(symbol)
        : symbol;
    const declaration = resolved?.valueDeclaration;
    if (!declaration || !ts.isVariableDeclaration(declaration)) return null;
    if (!ts.isIdentifier(declaration.name)) return null;
    const moduleId = this.moduleOfFile.get(declaration.getSourceFile().fileName);
    if (moduleId === undefined) return null;
    const [line, column] = position(declaration.getSourceFile(), declaration.name);
    const ref: ValueRef = {
      kind: 'binding',
      binding: `${moduleId}#${declaration.name.text}@${line}:${column}`,
    };
    if (declaration.initializer && depth < MAX_BINDING_DEPTH) {
      ref.init = this.valueOf(declaration.initializer, this.ownerOf(declaration), depth + 1);
    }
    return ref;
  }

  /** The node whose code contains a syntax node: the nearest declared function, or `<module>`. */
  private ownerOf(node: ts.Node): string {
    for (let current = node.parent; current; current = current.parent) {
      const declared = this.declarations.get(current);
      if (declared) return declared;
    }
    return `${this.moduleOf(node)}#${MODULE_INIT}`;
  }

  private moduleOf(node: ts.Node): string {
    return this.moduleOfFile.get(node.getSourceFile().fileName) as string;
  }

  private recordEvent(
    call: ts.CallExpression | ts.NewExpression,
    callee: ts.Expression,
    args: ts.NodeArray<ts.Expression>,
    owner: () => string,
    at: Position,
  ): void {
    const [first, second] = args;
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(callee)) return;
    if (!first || !ts.isStringLiteralLike(first)) return;
    const method = callee.name.text;
    const receiver = this.checker.getTypeAtLocation(callee.expression).getSymbol();
    if (EMIT_METHODS.has(method)) {
      this.emits.push({ owner: owner(), event: first.text, at, receiver });
    } else if (LISTEN_METHODS.has(method) && second) {
      const handler = this.functionTarget(second);
      if (handler) this.listeners.push({ event: first.text, handler, receiver });
    }
  }

  /** What a callee expression calls: a project function, a package export, or nothing known. */
  private resolveCallee(callee: ts.Expression, isNew: boolean, moduleId: string): Target | null {
    const nameNode = calleeName(callee);
    if (!nameNode) return null;
    const symbol = this.checker.getSymbolAtLocation(nameNode);
    const id = symbol ? this.functionOfSymbol(symbol, isNew) : null;
    if (id) return { kind: 'project', id, confidence: this.confidenceOf(callee, moduleId) };
    return this.externalTarget(callee);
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

  /** The node id of the function a symbol stands for, following imports and object shorthand. */
  private functionOfSymbol(symbol: ts.Symbol, isNew: boolean): string | null {
    const resolved =
      symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol;
    for (const declaration of resolved.declarations ?? []) {
      const id = this.functionOfDeclaration(declaration, isNew);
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

  /** A function given as a value: an inline function or a name that refers to one. */
  private functionTarget(expression: ts.Expression): string | null {
    const value = unwrap(expression);
    const inline = this.declarations.get(value);
    if (inline) return inline;
    const nameNode = calleeName(value);
    if (!nameNode) return null;
    const symbol = this.checker.getSymbolAtLocation(nameNode);
    return symbol ? this.functionOfSymbol(symbol, false) : null;
  }

  /** Calls into a package: `bcrypt.compare` from `import bcrypt from 'bcrypt'` is `pkg:bcrypt#compare`. */
  private externalTarget(callee: ts.Expression): Target | null {
    const chain: string[] = [];
    let root = callee;
    while (ts.isPropertyAccessExpression(root)) {
      chain.unshift(root.name.text);
      root = unwrap(root.expression);
    }
    if (!ts.isIdentifier(root)) return null;
    const symbol = this.checker.getSymbolAtLocation(root);
    const origin = symbol ? importOrigin(symbol) : null;
    if (!origin) return null;
    const module = this.project.resolveSpecifier(origin.specifier, root.getSourceFile().fileName);
    if (!module.startsWith('pkg:') && !module.startsWith('unresolved:')) return null;
    const path = origin.name === 'default' || origin.name === '*' ? chain : [origin.name, ...chain];
    return { kind: 'external', module, path: path.length > 0 ? path.join('.') : 'default' };
  }

  private external(target: Extract<Target, { kind: 'external' }>): string {
    const id = `${target.module}#${target.path}`;
    if (!this.extraNodes.has(id)) {
      this.extraNodes.set(id, { id, kind: 'external', name: target.path, module: target.module });
    }
    return id;
  }

  private moduleInit(sourceFile: ts.SourceFile, moduleId: string): string {
    const id = `${moduleId}#${MODULE_INIT}`;
    if (!this.extraNodes.has(id)) {
      const end = sourceFile.getLineAndCharacterOfPosition(sourceFile.getEnd());
      this.extraNodes.set(id, {
        id,
        kind: 'module-init',
        name: MODULE_INIT,
        module: moduleId,
        span: [1, 0, end.line + 1, end.character],
      });
    }
    return id;
  }

  private addDynamic(owner: string, moduleId: string, at: Position): void {
    const id = `${moduleId}#${DYNAMIC}`;
    if (!this.extraNodes.has(id)) {
      this.extraNodes.set(id, { id, kind: 'dynamic', name: DYNAMIC, module: moduleId });
    }
    this.addEdge({ from: owner, to: id, kind: 'dynamic', at, confidence: 'unknown' });
  }

  /** The same call site reached twice (a function passed in two places) is one edge. */
  private addEdge(edge: EdgeDraft & { at: Position }): void {
    const key = `${edge.from}|${edge.to}|${edge.kind}|${edge.at.join(':')}`;
    if (!this.edges.has(key)) this.edges.set(key, edge);
  }

  /** Where a function calls each of its own parameters: parameter index to first call site. */
  private invocations(id: string): Map<number, Position> {
    const cached = this.invokedParams.get(id);
    if (cached) return cached;
    const found = new Map<number, Position>();
    const fn = this.declarationsById.get(id);
    if (fn && ts.isFunctionLike(fn)) {
      const params = fn.parameters;
      const sourceFile = fn.getSourceFile();
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(unwrap(node.expression))) {
          const declaration = this.checker.getSymbolAtLocation(
            unwrap(node.expression),
          )?.valueDeclaration;
          const index = declaration ? params.indexOf(declaration as ts.ParameterDeclaration) : -1;
          if (index >= 0 && !found.has(index)) found.set(index, position(sourceFile, node));
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(fn, visit);
    }
    this.invokedParams.set(id, found);
    return found;
  }
}

/** `import(name)` or `require(name)` with a specifier only known at runtime. */
function isComputedLoad(call: ts.CallExpression): boolean {
  const isLoader =
    call.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(call.expression) && call.expression.text === 'require');
  const [first] = call.arguments;
  return isLoader && first !== undefined && !ts.isStringLiteralLike(first);
}

/** `const api = { ... }`: its members are fixed where it is declared. */
function isConstObject(declaration: ts.Declaration | undefined): boolean {
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0 &&
    declaration.initializer !== undefined &&
    ts.isObjectLiteralExpression(unwrap(declaration.initializer))
  );
}

function calleeName(callee: ts.Expression): ts.Node | null {
  if (ts.isIdentifier(callee)) return callee;
  if (ts.isPropertyAccessExpression(callee)) return callee.name;
  if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) {
    return callee.argumentExpression;
  }
  return null;
}

/** The import a local name came from, as `{ specifier, name }` with `name` the exported name. */
function importOrigin(symbol: ts.Symbol): { specifier: string; name: string } | null {
  if (!(symbol.flags & ts.SymbolFlags.Alias)) return null;
  const declaration = symbol.declarations?.[0];
  if (!declaration) return null;

  let name: string;
  let node: ts.Node = declaration;
  if (ts.isImportSpecifier(declaration)) name = (declaration.propertyName ?? declaration.name).text;
  else if (ts.isImportClause(declaration)) name = 'default';
  else if (ts.isNamespaceImport(declaration)) name = '*';
  else if (ts.isBindingElement(declaration)) {
    const key = declaration.propertyName ?? declaration.name;
    if (!ts.isIdentifier(key)) return null;
    name = key.text;
  } else if (ts.isVariableDeclaration(declaration)) name = '*';
  else return null;

  while (!ts.isSourceFile(node)) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      return { specifier: node.moduleSpecifier.text, name };
    }
    if (ts.isVariableDeclaration(node)) {
      const specifier = node.initializer ? requiredSpecifier(unwrap(node.initializer)) : null;
      return specifier === null ? null : { specifier, name };
    }
    node = node.parent;
  }
  return null;
}

function requiredSpecifier(expression: ts.Expression): string | null {
  if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) return null;
  const [first] = expression.arguments;
  return expression.expression.text === 'require' && first && ts.isStringLiteralLike(first)
    ? first.text
    : null;
}

function isAwaited(call: ts.Node): boolean {
  let node = call.parent;
  while (ts.isParenthesizedExpression(node)) node = node.parent;
  return ts.isAwaitExpression(node);
}

function compare(a: string | number, b: string | number): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function shorten(text: string): string {
  const raw = text.replace(/\s+/g, ' ');
  return raw.length > MAX_ARG_LENGTH ? `${raw.slice(0, MAX_ARG_LENGTH - 1)}…` : raw;
}

function argument(
  arg: ts.Expression,
  index: number,
  params: readonly string[] | undefined,
  sourceFile: ts.SourceFile,
): { expr: string; param?: string } {
  const expr = shorten(arg.getText(sourceFile));
  const param = paramFor(index, params);
  return param ? { expr, param } : { expr };
}

function paramFor(index: number, params: readonly string[] | undefined): string | undefined {
  if (!params) return undefined;
  const own = params[index];
  if (own !== undefined) return own.startsWith('...') ? own.slice(3) : own;
  const last = params[params.length - 1];
  return last?.startsWith('...') ? last.slice(3) : undefined;
}

function position(sourceFile: ts.SourceFile, node: ts.Node): Position {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return [line + 1, character];
}
