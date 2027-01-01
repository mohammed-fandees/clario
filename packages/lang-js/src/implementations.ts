import ts from 'typescript';

/**
 * The classes that implement or extend each project type, so a call through an interface or an
 * abstract class can reach the code that runs. Built on first use: most projects need few lookups.
 */
export class Implementations {
  private subtypes: Map<ts.Symbol, ts.ClassLikeDeclaration[]> | undefined;
  private extensions = new Map<ts.Symbol, ts.Symbol[]>();

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly files: () => Iterable<ts.SourceFile>,
  ) {}

  /** Members with the same name as `member`, in every class below the type that declares it. */
  of(member: ts.Declaration): ts.ClassElement[] {
    const owner = member.parent;
    const name = ts.getNameOfDeclaration(member);
    if (!name || !(ts.isInterfaceDeclaration(owner) || ts.isClassLike(owner)) || !owner.name) {
      return [];
    }
    const symbol = this.checker.getSymbolAtLocation(owner.name);
    if (!symbol) return [];
    const text = name.getText();
    return this.under(symbol, text);
  }

  /** Members called `name` in every class below a type: what may run instead of the type's own. */
  under(type: ts.Symbol, name: string): ts.ClassElement[] {
    return this.below(type).flatMap((declaration) =>
      declaration.members.filter((item) => item.name?.getText() === name),
    );
  }

  private below(symbol: ts.Symbol): ts.ClassLikeDeclaration[] {
    this.subtypes ??= this.collect();
    const found = new Set<ts.ClassLikeDeclaration>();
    const seen = new Set<ts.Symbol>();
    const queue = [symbol];
    for (let current = queue.shift(); current; current = queue.shift()) {
      if (seen.has(current)) continue;
      seen.add(current);
      for (const declaration of this.subtypes.get(current) ?? []) found.add(declaration);
      queue.push(...(this.extensions.get(current) ?? []));
    }
    return [...found];
  }

  private collect(): Map<ts.Symbol, ts.ClassLikeDeclaration[]> {
    const classes = new Map<ts.Symbol, ts.ClassLikeDeclaration[]>();
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node) || ts.isInterfaceDeclaration(node)) {
        const own = node.name && this.checker.getSymbolAtLocation(node.name);
        for (const type of node.heritageClauses?.flatMap((clause) => [...clause.types]) ?? []) {
          const base = this.symbolOf(type.expression);
          if (!base) continue;
          if (ts.isClassLike(node)) push(classes, base, node);
          if (own) push(this.extensions, base, own);
        }
      }
      ts.forEachChild(node, visit);
    };
    for (const file of this.files()) visit(file);
    return classes;
  }

  private symbolOf(expression: ts.Expression): ts.Symbol | undefined {
    const symbol = this.checker.getSymbolAtLocation(expression);
    return symbol && symbol.flags & ts.SymbolFlags.Alias
      ? this.checker.getAliasedSymbol(symbol)
      : symbol;
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
