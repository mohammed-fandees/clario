// @ts-check

import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Inputs reach a shell only inside double quotes, and these patterns keep them from
// being read as options or as a different package source.
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._:/@~^+-]*$/;

/**
 * Decides whether the action should comment at all, and rejects inputs it can't use safely.
 * A fork's pull request gets a read-only token, so skipping there is the clean outcome.
 *
 * @param {{
 *   env: Record<string, string | undefined>,
 *   hasRef: (ref: string) => boolean,
 * }} input
 * @returns {{ run: boolean, notice?: string }}
 */
export function checkRun({ env, hasRef }) {
  if (!env.PR_NUMBER) {
    return {
      run: false,
      notice: 'Clario impact: not a pull request, so there is nothing to comment on.',
    };
  }
  if (env.PR_HEAD_REPO !== env.REPO) {
    return {
      run: false,
      notice:
        'Clario impact: skipped, because this pull request comes from a fork and its token is read-only.',
    };
  }
  const base = env.BASE ?? '';
  if (!BRANCH.test(base)) {
    throw new Error(`The base "${base}" is not a branch name Clario can use.`);
  }
  const version = env.VERSION ?? '';
  if (!VERSION.test(version)) {
    throw new Error(`The version "${version}" is not a version or tag Clario can use.`);
  }
  if (!hasRef(`origin/${base}`)) {
    throw new Error(
      `Can't find origin/${base}. Check out the repository with "fetch-depth: 0" so the base branch is there.`,
    );
  }
  return { run: true };
}

/** @param {string} ref */
const gitHasRef = (ref) =>
  spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' })
    .status === 0;

function main() {
  try {
    const result = checkRun({ env: process.env, hasRef: gitHasRef });
    if (result.notice) console.log(`::notice::${result.notice}`);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `run=${result.run}\n`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`::error::${message.replaceAll('\n', ' ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
