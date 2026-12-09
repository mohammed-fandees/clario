// @ts-check
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The first line of every comment `clario impact --markdown` writes. */
export const MARKER = '<!-- clario-impact -->';

const BOT = 'github-actions[bot]';

/**
 * The comment this action left earlier. It has to come from the Actions bot and start with the
 * marker, so a person quoting the marker in a reply can't make the action edit the wrong comment.
 *
 * @param {{ id: number, user?: { login?: string } | null, body?: string | null }[]} comments
 * @returns {number | undefined}
 */
export function findComment(comments) {
  return comments.find((comment) => comment.user?.login === BOT && comment.body?.startsWith(MARKER))
    ?.id;
}

/**
 * Edits the earlier comment, or creates one. `gh` runs the GitHub CLI and returns its output.
 *
 * @param {{
 *   gh: (args: string[]) => string,
 *   repo: string,
 *   pr: string,
 *   body: string,
 *   bodyFile: string,
 * }} input
 * @returns {{ action: 'created' | 'updated', id?: number }}
 */
export function upsertComment({ gh, repo, pr, body, bodyFile }) {
  if (!body.startsWith(MARKER)) {
    throw new Error(
      'The output is not an impact comment. This version of clario has no --markdown; use 0.4.0 or newer.',
    );
  }
  const listing = gh([
    'api',
    '--paginate',
    '--slurp',
    `repos/${repo}/issues/${pr}/comments?per_page=100`,
  ]);
  const pages = /** @type {unknown[][]} */ (JSON.parse(listing));
  const id = findComment(/** @type {Parameters<typeof findComment>[0]} */ (pages.flat()));
  const field = ['-F', `body=@${bodyFile}`];
  if (id === undefined) {
    gh(['api', '--method', 'POST', `repos/${repo}/issues/${pr}/comments`, ...field]);
    return { action: 'created' };
  }
  gh(['api', '--method', 'PATCH', `repos/${repo}/issues/comments/${id}`, ...field]);
  return { action: 'updated', id };
}

/** @param {string[]} args */
const runGh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function main() {
  try {
    const { REPO, PR_NUMBER, BODY_FILE } = process.env;
    if (!REPO || !PR_NUMBER || !BODY_FILE)
      throw new Error('REPO, PR_NUMBER and BODY_FILE are required.');
    const body = readFileSync(BODY_FILE, 'utf8');
    const result = upsertComment({
      gh: runGh,
      repo: REPO,
      pr: PR_NUMBER,
      body,
      bodyFile: BODY_FILE,
    });
    console.log(`Clario impact comment ${result.action}.`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.log(`::error::${message.replaceAll('\n', ' ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
