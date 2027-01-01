import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, join, relative } from 'node:path';
import type { ProjectInput } from '@clario/core';
import ts from 'typescript';
import { configIn, resolutions } from './configs.ts';
import { unsafeReason } from './guard.ts';
import { languageOf } from './languages.ts';
import { REACT_DECLARATIONS, REACT_TYPES } from './react-types.ts';

/** npm package name at the start of a bare specifier; the rest is a subpath. */
const PACKAGE_NAME = /^(?:@[a-z0-9-][a-z0-9._-]*\/)?[a-z0-9-][a-z0-9._-]*(?=\/|$)/;

/** The language's own types as parsed files: the same for every project, and read once. */
const languageTypes = new Map<string, ts.SourceFile | undefined>();

/** One TypeScript program over the scanned files, shared by resolution and linking. */
export interface Project {
  /** Scanned files, unique and sorted. */
  ids: string[];
  checker: ts.TypeChecker;
  sourceFile(id: string): ts.SourceFile;
  /** Module id an import specifier points at: a project file, `pkg:<name>` or `unresolved:<specifier>`. */
  resolveSpecifier(specifier: string, containingFile: string): string;
}

export function createProject({
  root,
  files,
  aliases = {},
  textOf,
  onSkip,
  onWarning,
  onProgress,
}: ProjectInput): Project {
  for (const file of files) languageOf(file);

  const options = compilerOptions(root);
  const host = ts.createCompilerHost(options);
  // The depth check and the program both read each file; the second read comes from memory.
  const texts = new Map<string, string | undefined>();
  const readFromDisk = host.readFile.bind(host);
  const given = givenFiles(root, files, textOf, host);
  host.readFile = (name) => {
    if (name === REACT_TYPES) return REACT_DECLARATIONS;
    if (!texts.has(name)) texts.set(name, given.textAt(name) ?? readFromDisk(name));
    return texts.get(name);
  };

  const skipped = new Set<string>();
  const usable: string[] = [];
  // Every file is parsed twice: on its own to see that it is safe, then as part of the program.
  let parsed = 0;
  const oneParsed = () => {
    parsed += 1;
    onProgress?.('read', Math.min(parsed / (files.length * 2), 1));
  };
  const scanned = new Set<string>();
  for (const file of files) {
    scanned.add(host.getCanonicalFileName(join(root, file)));
    oneParsed();
    const text = host.readFile(join(root, file));
    const reason = text === undefined ? null : unsafeReason(file, text);
    if (reason === null) {
      usable.push(file);
      continue;
    }
    skipped.add(host.getCanonicalFileName(join(root, file)));
    onSkip?.(file, reason);
  }
  // A skipped file stays out of the program even when another file imports it.
  const hidden = (name: string) => skipped.has(host.getCanonicalFileName(name));
  const { getSourceFile, fileExists } = host;
  const ownTypes = dirname(host.getDefaultLibFileName(options));
  host.getSourceFile = (name, ...rest) => {
    if (scanned.has(host.getCanonicalFileName(name))) oneParsed();
    if (hidden(name)) return undefined;
    if (dirname(name) !== ownTypes) return getSourceFile(name, ...rest);
    const key = JSON.stringify([name, rest[0]]);
    const file = languageTypes.get(key) ?? getSourceFile(name, ...rest);
    languageTypes.set(key, file);
    return file;
  };
  host.fileExists = (name) =>
    !hidden(name) && (given.textAt(name) !== undefined || fileExists(name));
  // Resolution looks for a file only in a folder that is there, and a deleted one may not be.
  const directoryExists = host.directoryExists?.bind(host);
  host.directoryExists = (name) => given.hasFolder(name) || (directoryExists?.(name) ?? true);

  const own = { root, ids: usable, textOf: (id: string) => host.readFile(join(root, id)) };
  const resolutionOf = resolutions(root, options, host, own, (file, message) =>
    onWarning?.(file, message),
  );
  const aliasEntries = Object.entries(aliases).sort(([a], [b]) => b.length - a.length);
  /** What an alias from the Clario config stands for, as a path; the longest one wins. */
  const unaliased = (specifier: string): string | undefined => {
    const entry = aliasEntries.find(
      ([alias]) => specifier === alias || specifier.startsWith(`${alias}/`),
    );
    return entry && join(root, entry[1], specifier.slice(entry[0].length));
  };
  const find = (specifier: string, containingFile: string): ts.ResolvedModuleFull | undefined => {
    const { options: own, cache } = resolutionOf(containingFile);
    return ts.resolveModuleName(specifier, containingFile, own, host, cache).resolvedModule;
  };
  host.resolveModuleNameLiterals = (literals, containingFile) =>
    literals.map(({ text }) => {
      const path = unaliased(text);
      return {
        resolvedModule:
          find(text, containingFile) ?? (path ? find(path, containingFile) : undefined),
      };
    });

  const program = ts.createProgram({
    rootNames: [...usable.map((file) => join(root, file)), REACT_TYPES],
    options,
    host,
  });
  for (const file of usable) {
    const first = firstSyntaxError(program.getSourceFile(join(root, file)));
    if (first) {
      onWarning?.(
        file,
        `has a syntax error at line ${first.line}: ${first.message}. Functions near it may be missing from the map.`,
      );
    }
  }
  const known = new Set(usable);

  const toProjectPath = (absolute: string): string =>
    relative(root, absolute).split('\\').join('/');

  const resolveWith = (specifier: string, containingFile: string): string | null => {
    const resolvedModule = find(specifier, containingFile);
    if (!resolvedModule) return null;
    if (resolvedModule.isExternalLibraryImport) {
      const installed = resolvedModule.packageId?.name;
      return `pkg:${installed ? typedPackage(installed) : (packageName(specifier) ?? specifier)}`;
    }
    const path = toProjectPath(resolvedModule.resolvedFileName);
    return known.has(path) ? path : `unresolved:${specifier}`;
  };

  // Looking a package up reads the disk, and a big project asks about the same few thousands of times.
  const resolved = new Map<string, string>();
  const remember = (specifier: string, containingFile: string, find: () => string): string => {
    const key = `${dirname(containingFile)}\0${specifier}`;
    const module = resolved.get(key) ?? find();
    resolved.set(key, module);
    return module;
  };

  const lookUp = (specifier: string, containingFile: string): string => {
    const viaProject = resolveWith(specifier, containingFile);
    if (viaProject) return viaProject;

    const path = unaliased(specifier);
    if (path) return resolveWith(path, containingFile) ?? `unresolved:${specifier}`;

    const name = packageName(specifier);
    return name ? `pkg:${name}` : `unresolved:${specifier}`;
  };

  return {
    ids: [...known].sort(),
    checker: program.getTypeChecker(),
    sourceFile(id) {
      const sourceFile = program.getSourceFile(join(root, id));
      if (!sourceFile) throw new Error(`Could not read ${id}`);
      return sourceFile;
    },
    resolveSpecifier(specifier, containingFile) {
      if (isBuiltin(specifier)) return `pkg:node:${specifier.replace(/^node:/, '')}`;
      return remember(specifier, containingFile, () => lookUp(specifier, containingFile));
    },
  };
}

/** The files whose text was handed over, by where they would be on disk. */
function givenFiles(
  root: string,
  files: readonly string[],
  textOf: ProjectInput['textOf'],
  host: ts.CompilerHost,
): { textAt(name: string): string | undefined; hasFolder(name: string): boolean } {
  const keyOf = (name: string) => host.getCanonicalFileName(name.replaceAll('\\', '/'));
  const texts = new Map<string, string>();
  const folders = new Set<string>();
  for (const file of textOf ? files : []) {
    const text = textOf?.(file);
    if (text === undefined) continue;
    const key = keyOf(join(root, file));
    texts.set(key, text);
    for (let at = key.lastIndexOf('/'); at > 0; at = key.lastIndexOf('/', at - 1)) {
      folders.add(key.slice(0, at));
    }
  }
  return {
    textAt: (name) => (texts.size > 0 ? texts.get(keyOf(name)) : undefined),
    hasFolder: (name) => folders.has(keyOf(name).replace(/\/$/, '')),
  };
}

/** The first error the parser itself reported, which is where error recovery may drop code. */
function firstSyntaxError(
  sourceFile: ts.SourceFile | undefined,
): { line: number; message: string } | undefined {
  const diagnostics = (sourceFile as { parseDiagnostics?: readonly ts.DiagnosticWithLocation[] })
    ?.parseDiagnostics;
  const first = diagnostics?.[0];
  if (!sourceFile || !first) return undefined;
  const { line } = sourceFile.getLineAndCharacterOfPosition(first.start);
  return {
    line: line + 1,
    message: ts.flattenDiagnosticMessageText(first.messageText, ' ').replace(/\.$/, ''),
  };
}

function compilerOptions(root: string): ts.CompilerOptions {
  const defaults: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    allowImportingTsExtensions: true,
    resolveJsonModule: true,
  };
  return {
    ...defaults,
    ...configIn(root)?.options,
    allowJs: true,
    noEmit: true,
    // Only the given files are analyzed: don't pull in node_modules or @types. The language's own
    // types say what comes out of a list, a map, a promise or an import, and ship with TypeScript.
    noResolve: true,
    noLib: false,
    lib: ['lib.esnext.d.ts'],
    types: [],
  };
}

/** `@types/express` describes `express`, and `@types/babel__core` describes `@babel/core`. */
function typedPackage(name: string): string {
  const described = /^@types\/(.+)$/.exec(name)?.[1];
  if (!described) return name;
  return described.includes('__') ? `@${described.replace('__', '/')}` : described;
}

function packageName(specifier: string): string | null {
  if (specifier.startsWith('.') || isAbsolute(specifier)) return null;
  return PACKAGE_NAME.exec(specifier)?.[0] ?? null;
}
