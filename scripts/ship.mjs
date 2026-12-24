// @ts-check
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const DEFAULT_SPEC = '.ship.md';
const PUBLIC_PACKAGE = 'clario';
const VERSION_BRANCH = 'changeset-release/main';
const FIELDS = ['title', 'branch', 'bump', 'note'];
const BUMPS = ['none', 'patch', 'minor', 'major'];
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
/** Untracked folders of local tools. They are never part of a change. */
const LOCAL_ONLY = ['.claude/'];

const USAGE = `Usage:
  pnpm ship [file]             check, commit, push and open (or update) the pull request
  pnpm ship [file] --release   the same, then merge it and publish the release
  pnpm ship --release <number> merge an open pull request and publish the release

The file defaults to ${DEFAULT_SPEC}. docs/RELEASING.md describes it.`;

/**
 * @typedef {{ title: string, branch: string, bump: string, note: string, body: string }} Spec
 * @typedef {(command: string, args: string[]) => string} Run
 * @typedef {{ number: number, url: string }} PullRequest
 */

/**
 * @param {string} text
 * @returns {Spec}
 */
export function parseSpec(text) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replaceAll('\r\n', '\n'));
  if (!match)
    throw new Error('The file has to start with a block of fields between two --- lines.');
  /** @type {Record<string, string>} */
  const fields = { bump: 'none', note: '' };
  for (const line of (match[1] ?? '').split('\n').filter((item) => item.trim())) {
    const colon = line.indexOf(':');
    const name = line.slice(0, colon).trim();
    if (!FIELDS.includes(name)) {
      throw new Error(`Unknown field "${name || line}". Use ${FIELDS.join(', ')}.`);
    }
    fields[name] = line
      .slice(colon + 1)
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2');
  }
  const { title = '', branch = '', bump = '', note = '' } = fields;
  const body = (match[2] ?? '').trimStart();
  if (!title) throw new Error('The title is missing.');
  if (!BRANCH.test(branch) || branch === 'main') {
    throw new Error(`"${branch}" can't be the branch of a pull request.`);
  }
  if (!BUMPS.includes(bump)) throw new Error(`The bump is one of ${BUMPS.join(', ')}.`);
  if (bump !== 'none' && !note) throw new Error('A bump needs a note for the changelog.');
  if (!body.trim()) throw new Error('The body is empty: write the pull request description.');
  return { title, branch, bump, note, body };
}

/** @param {Pick<Spec, 'bump' | 'note'>} spec */
export const changesetText = ({ bump, note }) =>
  `---\n"${PUBLIC_PACKAGE}": ${bump}\n---\n\n${note}\n`;

/**
 * @param {string} status output of `git status --porcelain -z`
 * @returns {{ path: string, staged: boolean }[]}
 */
function changes(status) {
  const parts = status.split('\0').filter(Boolean);
  const found = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = /** @type {string} */ (parts[i]);
    const staged = !' ?'.includes(entry[0] ?? ' ');
    found.push({ path: entry.slice(3), staged });
    // A rename is followed by the old name as an entry of its own.
    if (entry[0] === 'R') found.push({ path: /** @type {string} */ (parts[++i]), staged });
  }
  return found.filter(({ path }) => !LOCAL_ONLY.some((folder) => path.startsWith(folder)));
}

/**
 * What goes into the commit: the staged files when there are any, else every change.
 *
 * @param {string} status
 */
export function filesToCommit(status) {
  const all = changes(status);
  const staged = all.filter((item) => item.staged);
  return (staged.length > 0 ? staged : all).map((item) => item.path);
}

/** Whether a file is part of what a package ships. Its tests and tool settings are not. @param {string} file */
export const needsChangeset = (file) =>
  /^packages\/[^/]+\//.test(file) &&
  !/^packages\/[^/]+\/(?:tests|e2e)\/|\/(?:vitest|playwright)\.config\.ts$/.test(file);

/** Wraps at 72 columns: commitlint refuses long body lines. @param {string} text */
const wrap = (text) => text.replace(/(?![^\n]{1,72}$)([^\n]{1,72})\s/g, '$1\n');

/** @param {string} text @param {string} what @returns {any} */
function json(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Couldn't read ${what} from gh.`);
  }
}

/**
 * @param {{
 *   run: Run,
 *   spec: Spec,
 *   write: (file: string, text: string) => void,
 *   exists: (file: string) => boolean,
 *   log: (line: string) => void,
 * }} input
 * @returns {PullRequest}
 */
export function openPullRequest({ run, spec, write, exists, log }) {
  const { title, branch, bump, note, body } = spec;
  const current = run('git', ['branch', '--show-current']).trim();
  if (current !== branch && current !== 'main') {
    throw new Error(`You are on ${current || 'no branch'}, but the file is for ${branch}.`);
  }
  run('git', ['fetch', '--quiet', 'origin', 'main']);
  try {
    run('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD']);
  } catch {
    throw new Error('The branch is behind origin/main. Rebase it first, then ship again.');
  }

  const status = run('git', ['status', '--porcelain', '-z', '--untracked-files=all']);
  const files = filesToCommit(status);
  const hasStaged = changes(status).some((item) => item.staged);
  const committed = run('git', ['diff', '--name-only', 'origin/main...HEAD']).split('\n');
  const changeset = `.changeset/${branch.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.md`;
  const isChangeset = (/** @type {string} */ file) => /^\.changeset\/.+\.md$/.test(file);
  if (bump !== 'none' && !exists(changeset)) {
    write(changeset, changesetText({ bump, note }));
    files.push(changeset);
  }
  const touched = [...files, ...committed];
  if (touched.some(needsChangeset) && !touched.some(isChangeset)) {
    throw new Error('packages/ changed with no changeset. Set bump and note in the file.');
  }

  if (current === 'main') run('git', ['switch', '-c', branch]);
  log('Running pnpm check');
  run('pnpm', ['check']);

  if (files.length > 0) {
    // With a hand-picked index only the changeset is added, so the rest stays out of the commit.
    const toAdd = hasStaged ? files.filter(isChangeset) : files;
    if (toAdd.length > 0) run('git', ['add', '--', ...toAdd]);
    run('git', ['commit', '--quiet', '-m', title, ...(note ? ['-m', wrap(note)] : [])]);
    log(`Committed ${files.length} files`);
  }
  run('git', ['push', '--quiet', '-u', 'origin', branch]);

  const bodyFile = join(mkdtempSync(join(tmpdir(), 'clario-ship-')), 'body.md');
  write(bodyFile, body);
  const listed = run('gh', [
    'pr',
    'list',
    '--head',
    branch,
    '--state',
    'open',
    '--json',
    'number,url',
  ]);
  const [existing] = /** @type {PullRequest[]} */ (json(listed, 'the pull requests'));
  const details = ['--title', title, '--body-file', bodyFile];
  if (existing) {
    run('gh', ['pr', 'edit', String(existing.number), ...details]);
    return existing;
  }
  const url = run('gh', ['pr', 'create', '--base', 'main', '--head', branch, ...details]).trim();
  return { number: Number(url.split('/').at(-1)), url };
}

const POLL_MS = 10_000;
const MAX_POLLS = 30;

/**
 * Merges a pull request once its checks pass, then the version pull request the Release workflow
 * opens, and waits for that workflow to publish. Versions, tags and the npm publish stay in CI,
 * where provenance comes from. A failed check stops everything: nothing here bypasses one.
 *
 * @param {{
 *   run: Run,
 *   pr: number,
 *   log: (line: string) => void,
 *   sleep: (ms: number) => Promise<void>,
 * }} input
 * @returns {Promise<{ tag: string | null }>}
 */
export async function release({ run, pr, log, sleep }) {
  /**
   * @template T
   * @param {string} what
   * @param {() => T | undefined} attempt
   * @returns {Promise<T>}
   */
  const until = async (what, attempt) => {
    for (let i = 0; i < MAX_POLLS; i++) {
      const found = attempt();
      if (found !== undefined) return found;
      await sleep(POLL_MS);
    }
    throw new Error(`Gave up waiting for ${what}.`);
  };

  const merge = async (/** @type {number} */ number) => {
    const text = run('gh', ['pr', 'view', String(number), '--json', 'title,headRefOid,state']);
    const { title, headRefOid, state } = json(text, `pull request ${number}`);
    if (state === 'OPEN') {
      log(`Waiting for the checks of #${number}`);
      await until(`the checks of #${number}`, () => {
        try {
          run('gh', ['pr', 'checks', String(number), '--required', '--watch', '--fail-fast']);
          return true;
        } catch (error) {
          // Checks take a few seconds to appear after a push.
          if (/no (required )?checks reported/.test(String(error))) return undefined;
          throw error;
        }
      });
      run('gh', [
        'pr',
        'merge',
        String(number),
        '--squash',
        '--subject',
        `${title} (#${number})`,
        '--match-head-commit',
        headRefOid,
      ]);
      log(`Merged #${number}`);
    }
    return run('gh', [
      'pr',
      'view',
      String(number),
      '--json',
      'mergeCommit',
      '--jq',
      '.mergeCommit.oid',
    ]).trim();
  };

  const releaseWorkflow = async (/** @type {string} */ commit) => {
    log('Waiting for the Release workflow');
    const id = await until('the Release workflow', () => {
      const runs = json(
        run('gh', [
          'run',
          'list',
          '--workflow',
          'release.yml',
          '--commit',
          commit,
          '--json',
          'databaseId',
        ]),
        'the workflow runs',
      );
      return /** @type {number | undefined} */ (runs[0]?.databaseId);
    });
    run('gh', ['run', 'watch', String(id), '--exit-status', '--interval', '15']);
  };

  const latestTag = () => {
    const listed = run('gh', ['release', 'list', '--limit', '1', '--json', 'tagName']);
    return /** @type {string | undefined} */ (json(listed, 'the releases')[0]?.tagName);
  };

  const before = latestTag();
  const commit = await merge(pr);
  run('git', ['fetch', '--quiet', 'origin', 'main']);
  const pending = run('git', ['ls-tree', '--name-only', commit, '.changeset/'])
    .split('\n')
    .some((file) => file.endsWith('.md'));
  if (!pending) {
    log('No changeset is pending, so there is nothing to publish.');
    return { tag: null };
  }

  await releaseWorkflow(commit);
  const listed = run('gh', [
    'pr',
    'list',
    '--head',
    VERSION_BRANCH,
    '--state',
    'open',
    '--json',
    'number,url',
  ]);
  const [version] = /** @type {PullRequest[]} */ (json(listed, 'the version pull request'));
  if (!version) throw new Error('The Release workflow opened no version pull request.');
  // GitHub starts no checks for a pull request its own token opened; reopening it as you does.
  run('gh', ['pr', 'close', String(version.number)]);
  run('gh', ['pr', 'reopen', String(version.number)]);
  await releaseWorkflow(await merge(version.number));

  const tag = latestTag();
  if (!tag || tag === before) throw new Error('The workflow ended with no new release.');
  return { tag };
}

const TAIL_LINES = 40;

/**
 * The part of a failed command's output worth reading. Turbo mixes the lines of every task and
 * names the failed ones at the end, so theirs are picked out.
 *
 * @param {string} output
 */
export function failureTail(output) {
  const lines = output.trim().split('\n');
  const failed = [...output.matchAll(/^Failed:\s+(.+)$/gm)]
    .flatMap((match) => (match[1] ?? '').split(','))
    .map((task) => `${task.trim().replace('#', ':')}:`);
  const own = lines.filter((line) => failed.some((prefix) => line.startsWith(prefix)));
  return (own.length > 0 ? own : lines).slice(-TAIL_LINES).join('\n');
}

/** Runs a command quietly. Only a failure prints, and only the end of its output. @type {Run} */
function runCommand(command, args) {
  const options = /** @type {const} */ ({ encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const result =
    command === 'pnpm'
      ? // pnpm is a .cmd file on Windows, which only a shell can start. Its arguments are constants.
        spawnSync([command, ...args].join(' '), { ...options, shell: true })
      : spawnSync(command, args, options);
  if (result.error) throw new Error(`Couldn't start ${command}: ${result.error.message}`);
  if (result.status !== 0) {
    // Turbo writes its summary in color even to a pipe when the environment asks for it.
    const output = stripVTControlCharacters(`${result.stdout}\n${result.stderr}`);
    const logFile = join(mkdtempSync(join(tmpdir(), 'clario-ship-')), 'output.log');
    writeFileSync(logFile, output);
    throw new Error(
      `${command} ${args.slice(0, 3).join(' ')} failed:\n${failureTail(output)}\nFull output: ${logFile}`,
    );
  }
  return result.stdout;
}

async function main() {
  const args = process.argv.slice(2);
  const wantsRelease = args.includes('--release');
  const [target, ...extra] = args.filter((arg) => arg !== '--release');
  if (args.includes('--help') || extra.length > 0 || target?.startsWith('-')) {
    console.log(USAGE);
    process.exitCode = args.includes('--help') ? 0 : 2;
    return;
  }
  const log = (/** @type {string} */ line) => console.log(line);
  const sleep = (/** @type {number} */ ms) =>
    new Promise((/** @type {(value: void) => void} */ done) => setTimeout(done, ms));
  try {
    let pr = target && /^\d+$/.test(target) ? Number(target) : undefined;
    if (pr !== undefined && !wantsRelease) throw new Error('Add --release to merge that one.');
    if (pr === undefined) {
      const file = target ?? DEFAULT_SPEC;
      if (!existsSync(file)) throw new Error(`Can't find ${file}.\n\n${USAGE}`);
      const opened = openPullRequest({
        run: runCommand,
        spec: parseSpec(readFileSync(file, 'utf8')),
        write: writeFileSync,
        exists: existsSync,
        log,
      });
      log(`Pull request: ${opened.url}`);
      pr = opened.number;
    }
    if (!wantsRelease) return;
    const { tag } = await release({ run: runCommand, pr, log, sleep });
    if (tag) log(`Released ${tag}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
