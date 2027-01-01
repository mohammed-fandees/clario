import { existsSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { type ChangedSpan, coverage, viewTrail } from '@clario/core';
import type { CgraphDocument } from '@clario/schema';
import { type CommandDef, defineCommand, runCommand } from 'citty';
import pkg from '../package.json' with { type: 'json' };
import { mapPackages, packageAliases, projectRoots } from './alias.ts';
import { type Touched, touchedBy } from './before.ts';
import { loadConfig } from './config.ts';
import { changedConfig, describeConfig } from './config-changes.ts';
import { renderContext } from './context.ts';
import { describeCopies, unchangedCopies } from './copies.ts';
import { describeNoFunctions, describeStillImported, stillImported } from './deleted.ts';
import { wouldScan } from './discover.ts';
import { escapeText } from './escape.ts';
import { changesSince, type GitChanges } from './git.ts';
import { renderHelp } from './help.ts';
import { inViews, renderImpactComment } from './impact-markdown.ts';
import { EXIT_FAILURE, EXIT_USAGE, Failure, type Io, UsageError } from './io.ts';
import { adapterOf } from './languages.ts';
import { checkOptions } from './options.ts';
import { findNode, related, shortName, where } from './query.ts';
import { analyzeFolder, DEFAULT_OUT, scanFolder, timestamp, withListener } from './scan.ts';
import { describeSetup, setupChanges, withoutSetup } from './setup.ts';
import { describeIssues, readDocument } from './store.ts';
import { describeTopLevel, type TopLevelChange, topLevelChanges } from './top-level.ts';
import { describeUncalled, uncalledAmong } from './uncalled.ts';
import { describeUnmapped } from './unmapped.ts';
import { UPDATE_COMMAND } from './update.ts';
import { viewCommand } from './view/command.ts';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Says how much of the project the paths explain; silent when there are no functions to cover. */
function describeCoverage(doc: CgraphDocument): string {
  const { functions, reached, onlyFromUncalled, cut, unknownCalls } = coverage(doc);
  if (functions === 0) return '';
  const share = Math.floor((reached / functions) * 100);
  const lost = unknownCalls > 0 ? ` ${plural(unknownCalls, 'call')} couldn't be followed.` : '';
  const uncalled =
    onlyFromUncalled > 0
      ? `${onlyFromUncalled} of the functions reached ${onlyFromUncalled === 1 ? 'is' : 'are'} there only through exports nothing was found calling.\n`
      : '';
  const short =
    cut > 0
      ? `Paths stop at the depth limit before ${plural(cut, 'function')}. Raise maxDepth to follow them further.\n`
      : '';
  return `Paths reach ${reached} of ${functions} of your own functions (${share}%).${lost}\n${uncalled}${short}`;
}

const SOURCE_LIKE = /(?:^|\/)[^/]+\.(\w+)(?:\?.*)?$/;

/** Imports that lead to none of the scanned files, without styles, pictures and other data. */
function describeLostImports({ modules }: CgraphDocument): string {
  const lost = modules.flatMap(({ id, imports }) =>
    imports
      .filter(({ from }) => from.startsWith('unresolved:'))
      .map(({ from }) => ({ id, to: from.slice('unresolved:'.length) }))
      .filter(({ to }) => !SOURCE_LIKE.test(to) || adapterOf(to) !== undefined),
  );
  const [first] = lost.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
  if (!first) return '';
  const like = `${escapeText(first.to)} in ${escapeText(first.id)}`;
  return lost.length === 1
    ? `1 import leads to no file in the scan: ${like}. Calls through it are missing.\n`
    : `${lost.length} imports lead to no file in the scan, like ${like}. Calls through them are missing.\n`;
}

/**
 * What the diff touches, compared with the project as it was at the base: the same files, with the
 * changed ones as git has them. Nothing is checked out.
 */
function compareWithBase(
  root: string,
  document: CgraphDocument,
  changes: GitChanges,
  deleted: readonly string[],
  io: Io,
): { result: Touched; topLevel: TopLevelChange[]; base: CgraphDocument } {
  const { before } = changes;
  const edited = changes.files.filter((file) => adapterOf(file) !== undefined);
  changes.load([...edited, ...deleted]);
  const old = new Map(
    [...edited, ...deleted].flatMap((file) => {
      const text = before(file);
      return text === undefined ? [] : [[file, text] as const];
    }),
  );
  const isNew = new Set(edited.filter((file) => !old.has(file)));
  const files = document.modules.map(({ id }) => id).filter((id) => !isNew.has(id));
  const textOf = (file: string) => old.get(file);
  const base =
    old.size === 0
      ? document
      : analyzeFolder(
          root,
          timestamp(io),
          undefined,
          {},
          {
            files: [...files, ...deleted].sort(),
            textOf,
          },
        ).document;
  const whole: ChangedSpan[] = deleted.map((file) => ({ file }));
  const written = topLevelChanges(root, document, changes.written);
  const gone = topLevelChanges(root, base, [...changes.removed, ...whole], undefined, textOf);
  const result = touchedBy(document, base, {
    written: changes.written,
    removed: [...changes.removed, ...whole],
    readers: written.flatMap((change) => change.readers),
    formerReaders: gone.flatMap((change) => change.readers),
  });
  return { result, topLevel: mergeTopLevel([...written, ...gone], document), base };
}

/** One entry per file, with the functions that are still there. */
function mergeTopLevel(
  changes: readonly TopLevelChange[],
  { nodes }: CgraphDocument,
): TopLevelChange[] {
  const known = new Set(nodes.map((node) => node.id));
  const byFile = new Map<string, TopLevelChange>();
  for (const { file, names, readers } of changes) {
    const same = byFile.get(file);
    const merge = (a: readonly string[] = [], b: readonly string[] = []) =>
      [...new Set([...a, ...b])].sort();
    byFile.set(file, {
      file,
      names: merge(same?.names, names),
      readers: merge(
        same?.readers,
        readers.filter((id) => known.has(id)),
      ),
    });
  }
  return [...byFile.values()].sort((a, b) => (a.file < b.file ? -1 : 1));
}

function folderOf(io: Io, dir: string | undefined): string {
  const root = resolve(io.cwd, dir ?? '.');
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Failure(`Can't find the folder ${dir ?? root}.`);
  }
  return root;
}

/** Package aliases for a map, saying on stderr when its packages can't be found. */
const aliasesFor = (io: Io, doc: CgraphDocument, file: string) => (): Map<string, string> => {
  const { folders, missing } = mapPackages(doc, projectRoots(io.cwd, file));
  if (missing) io.err(missing);
  return packageAliases(doc, folders);
};

const fileArg = {
  type: 'string',
  alias: 'f',
  description: 'The .cgraph file to read',
  default: DEFAULT_OUT,
} as const;

export function createMain(io: Io): CommandDef {
  const scan = defineCommand({
    meta: { name: 'scan', description: 'Map a project and write project.cgraph' },
    args: {
      dir: { type: 'positional', description: 'Folder to scan (default: here)', required: false },
      out: {
        type: 'string',
        alias: 'o',
        description: `Where to write the map (default: ${DEFAULT_OUT} in the folder)`,
      },
    },
    run({ args }) {
      const root = folderOf(io, args.dir);
      const out = args.out ? resolve(io.cwd, args.out) : resolve(root, DEFAULT_OUT);
      const shown = relative(io.cwd, out) || out;
      const { document, unchanged } = scanFolder(root, out, io);
      const { actions, features, nodes } = document.stats;
      io.out(
        `${unchanged ? `${shown} is unchanged` : `Wrote ${shown}`}: ${plural(nodes, 'function')}, ${plural(actions, 'action')}, ${plural(features, 'feature')}.\n${describeCoverage(document)}${describeLostImports(document)}`,
      );
    },
  });

  const validate = defineCommand({
    meta: { name: 'validate', description: 'Check that a .cgraph file is well formed' },
    args: {
      file: {
        type: 'positional',
        description: `File to check (default: ${DEFAULT_OUT})`,
        required: false,
      },
    },
    run({ args }) {
      const name = args.file ?? DEFAULT_OUT;
      const document = readDocument(io.cwd, name);
      io.out(
        `${name} is valid: ${plural(document.nodes.length, 'node')}, ${plural(document.edges.length, 'edge')}.\n`,
      );
    },
  });

  const query = defineCommand({
    meta: { name: 'query', description: 'List the callers or callees of a function' },
    args: {
      kind: { type: 'positional', description: 'callers or callees', required: true },
      id: {
        type: 'positional',
        description: 'Function id, or a name that is unique',
        required: true,
      },
      json: { type: 'boolean', alias: 'j', description: 'Print JSON instead of text' },
      file: fileArg,
    },
    run({ args }) {
      if (args.kind !== 'callers' && args.kind !== 'callees') {
        throw new UsageError(`Ask for callers or callees, not "${args.kind}".`);
      }
      const doc = readDocument(io.cwd, args.file);
      const aliases = aliasesFor(io, doc, args.file)();
      const node = findNode(doc, args.id, aliases);
      const found = related(doc, node, args.kind, aliases);
      if (args.json) {
        const place = node.span ? { file: node.module, line: node.span[0] } : { file: node.module };
        io.out(
          `${JSON.stringify({ node: { id: node.id, ...place }, [args.kind]: found }, null, 2)}\n`,
        );
        return;
      }
      if (found.length === 0) {
        io.out(
          args.kind === 'callers'
            ? `No calls to ${escapeText(shortName(node.id))} were found. Clario can miss a call, so search the code before you treat it as unused.\n`
            : `No calls were found in ${escapeText(shortName(node.id))}.\n`,
        );
        return;
      }
      const lines = found.map((item) => {
        const other = doc.nodes.find((n) => n.id === item.id);
        const site =
          item.at && args.kind === 'callers' ? `${other?.module}:${item.at[0]}` : where(other);
        return `  ${escapeText(shortName(item.id))}  ${escapeText(site)}  ${item.kind}`;
      });
      io.out(
        `${args.kind === 'callers' ? 'Callers' : 'Callees'} of ${escapeText(shortName(node.id))} (${escapeText(where(node))})\n${lines.join('\n')}\n`,
      );
    },
  });

  const context = defineCommand({
    meta: {
      name: 'context',
      description: 'Print a short digest of a feature, action or function, for an AI agent',
    },
    args: {
      name: {
        type: 'positional',
        description: 'Feature, action, view or function (default: the whole project)',
        required: false,
      },
      whole: {
        type: 'boolean',
        alias: 'w',
        description: 'Print long paths whole, with their views in place',
      },
      file: fileArg,
    },
    run({ args }) {
      const doc = readDocument(io.cwd, args.file);
      io.out(renderContext(doc, args.name, aliasesFor(io, doc, args.file), args.whole));
    },
  });

  const impactCommand = defineCommand({
    meta: { name: 'impact', description: 'Show which actions and features a git diff touches' },
    args: {
      dir: { type: 'positional', description: 'Project folder (default: here)', required: false },
      base: {
        type: 'string',
        alias: 'b',
        description: 'Branch, tag or commit to compare with, like origin/main',
        required: true,
      },
      json: { type: 'boolean', alias: 'j', description: 'Print JSON instead of text' },
      markdown: {
        type: 'boolean',
        alias: 'm',
        description: 'Print a pull request comment in Markdown',
      },
    },
    run({ args }) {
      if (args.json && args.markdown) {
        throw new UsageError('Use --markdown and --json one at a time.');
      }
      const root = folderOf(io, args.dir);
      const changes = changesSince(root, args.base);
      const { spans, files, before } = changes;
      const config = loadConfig(root);
      const deleted = changes.deleted.filter((file) => wouldScan(root, config, file));
      const { document } = withListener(
        args.json ? { ...io, terminal: undefined } : io,
        (listener) => analyzeFolder(root, timestamp(io), undefined, listener),
      );
      const { result, topLevel, base } = compareWithBase(root, document, changes, deleted, io);
      const runsModule = new Set(
        document.actions
          .filter((action) => result.actions.includes(action.id))
          .flatMap((action) => action.nodes),
      );
      const setup = setupChanges(
        root,
        document,
        base,
        files,
        before,
        (file) => result.isRewired || runsModule.has(`${file}#<module>`),
      );
      const settings = changedConfig(document, files);
      const imported = stillImported(document, deleted);
      const copies = unchangedCopies(root, document, spans, before);
      const changed = result.changed.length + result.gone.length;
      const removed = result.removed.map((action) => action.id);
      const uncalled = uncalledAmong(document, result.actions);
      const within = Object.fromEntries(
        result.actions.flatMap((id) => {
          const trail = viewTrail(document, id, result.changed);
          return trail.length > 0 ? [[id, trail]] : [];
        }),
      );
      if (args.json) {
        io.out(
          `${JSON.stringify({ base: args.base, files, deleted, changed: result.changed, affected: result.affected, actions: result.actions, features: result.features, unmapped: result.unmapped, ...(removed.length > 0 ? { removed } : {}), ...(result.gone.length > 0 ? { gone: result.gone } : {}), ...(Object.keys(within).length > 0 ? { within } : {}), ...(topLevel.length > 0 ? { topLevel } : {}), ...(settings.length > 0 ? { config: settings } : {}), ...(copies.length > 0 ? { copies } : {}), ...(setup.length > 0 ? { setup } : {}), ...(imported.length > 0 ? { stillImported: imported } : {}), ...(uncalled.length > 0 ? { uncalled } : {}) }, null, 2)}\n`,
        );
        return;
      }
      if (args.markdown) {
        io.out(
          renderImpactComment({
            document,
            files: files.length + deleted.length,
            changed,
            actions: result.actions,
            removed: result.removed.map((action) => action.name),
            within,
            unmapped: result.unmapped,
            deleted,
            topLevel,
            config: settings,
            copies,
            setup,
            stillImported: imported,
            uncalled,
          }),
        );
        return;
      }
      const notes = [
        ...describeStillImported(imported),
        ...describeSetup(setup, document),
        ...describeTopLevel(topLevel),
        ...describeConfig(settings),
      ];
      if (changed === 0 && result.actions.length === 0 && removed.length === 0) {
        io.out(`${describeNoFunctions(deleted.length > 0, notes)}\n`);
        return;
      }
      const names = (
        ids: string[],
        list: { id: string; name: string }[],
        more: (id: string) => string = () => '',
      ) =>
        ids.map((id) => `${list.find((item) => item.id === id)?.name ?? id}${more(id)}`).join(', ');
      io.out(
        `${plural(files.length + deleted.length, 'file')} changed, touching ${plural(changed, 'function')}.\n` +
          `Actions: ${
            names(result.actions, document.actions, (id) => inViews(within[id])) || 'none found'
          }\n` +
          (result.removed.length > 0
            ? `Removed: ${result.removed.map((action) => action.name).join(', ')}\n`
            : '') +
          `Features: ${names(result.features, document.features) || 'none found'}\n` +
          [
            ...describeUnmapped(
              withoutSetup(result.unmapped, setup),
              document,
              result.actions.length > 0,
            ),
            ...describeUncalled(uncalled, document),
            ...describeCopies(copies),
            ...notes,
          ]
            .map((line) => `${line}\n`)
            .join(''),
      );
    },
  });

  return defineCommand({
    meta: { name: 'clario', version: pkg.version, description: pkg.description },
    subCommands: { scan, validate, query, context, impact: impactCommand, view: viewCommand(io) },
  });
}

const HELP = new Set(['--help', '-h']);
const VERSION = new Set(['--version', '-v']);

async function update(io: Io): Promise<number> {
  io.out(`Updating clario ${pkg.version} with \`${UPDATE_COMMAND}\`...\n`);
  const code = io.update ? await io.update() : 1;
  if (code !== 0) {
    io.err(`Couldn't update clario. Run it yourself: ${UPDATE_COMMAND}\n`);
    return EXIT_FAILURE;
  }
  io.out('Done. Run `clario -v` to see the version you have now.\n');
  return 0;
}

export async function run(argv: readonly string[], io: Io): Promise<number> {
  const main = createMain(io);
  const rawArgs = [...argv];
  const commands = (main.subCommands ?? {}) as Record<string, CommandDef>;
  try {
    const [first, second] = rawArgs;
    if (rawArgs.length === 1 && first !== undefined && VERSION.has(first)) {
      io.out(`${pkg.version}\n`);
      return 0;
    }
    if (rawArgs.includes('--update')) {
      if (rawArgs.length > 1) throw new UsageError('--update works on its own: clario --update');
      return await update(io);
    }
    if (first === 'help') {
      if (second !== undefined && !(second in commands)) {
        throw new UsageError(`There's no command called "${second}".`);
      }
      io.out(`${await renderHelp(main, second, commands)}\n`);
      return 0;
    }
    if (rawArgs.some((arg) => HELP.has(arg))) {
      const name = rawArgs.find((arg) => arg in commands);
      io.out(`${await renderHelp(main, name, commands)}\n`);
      return 0;
    }
    checkOptions(rawArgs, commands);
    await runCommand(main, { rawArgs });
    return 0;
  } catch (error) {
    if (error instanceof Failure) {
      io.err(`${error.message}\n`);
      return EXIT_FAILURE;
    }
    if (error instanceof UsageError || (error instanceof Error && error.name === 'CLIError')) {
      io.err(`${error.message}\nRun \`clario --help\` to see what's available.\n`);
      return EXIT_USAGE;
    }
    throw error;
  }
}

export { describeIssues };
