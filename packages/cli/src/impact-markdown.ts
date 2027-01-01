import type { CgraphDocument } from '@clario/schema';
import { describeConfig } from './config-changes.ts';
import { describeCopies, type UnchangedCopies } from './copies.ts';
import { describeNoFunctions, describeStillImported, type StillImported } from './deleted.ts';
import { describeSetup, type SetupChange, withoutSetup } from './setup.ts';
import { describeTopLevel, type TopLevelChange } from './top-level.ts';
import { describeUncalled } from './uncalled.ts';
import { describeUnmapped } from './unmapped.ts';

/** The hidden first line the GitHub Action looks for, to edit its own comment instead of adding another. */
export const IMPACT_MARKER = '<!-- clario-impact -->';

const HEADING = '## Clario impact';

// GitHub rejects a comment over 65,536 characters. These caps keep the worst case near 30,000.
const MAX_ACTIONS = 50;
const MAX_DELETED = 20;
const MAX_NAME = 200;

export interface ImpactComment {
  document: CgraphDocument;
  files: number;
  changed: number;
  actions: readonly string[];
  /** For an action whose views hold the change, the views on the way to it. */
  within?: Readonly<Record<string, readonly string[]>>;
  deleted: readonly string[];
  unmapped?: readonly string[];
  topLevel?: readonly TopLevelChange[];
  config?: readonly string[];
  copies?: readonly UnchangedCopies[];
  setup?: readonly SetupChange[];
  stillImported?: readonly StillImported[];
  uncalled?: readonly string[];
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Names come from the project (package names, folders, routes), so they go in code spans:
 * a bare `@scope/pkg` would mention a GitHub user, and `*` or `<` would format the comment.
 */
const code = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').replaceAll('`', "'");
  return `\`${flat.length > MAX_NAME ? `${flat.slice(0, MAX_NAME)}…` : flat}\``;
};

/** ` in OrderTable > RefundDialog`, or nothing for a change on the action's own path. */
export const inViews = (
  trail: readonly string[] | undefined,
  quote: (text: string) => string = (text) => text,
): string => (trail && trail.length > 0 ? ` in ${quote(trail.join(' > '))}` : '');

function deletedLine(deleted: readonly string[]): string {
  const listed = deleted.slice(0, MAX_DELETED).map(code).join(', ');
  const rest = deleted.length - MAX_DELETED;
  const more = rest > 0 ? ` and ${plural(rest, 'more deleted file')}` : '';
  const pronoun = deleted.length === 1 ? 'it' : 'them';
  return `Couldn't map ${plural(deleted.length, 'deleted file')}: ${listed}${more}. Code that used ${pronoun} shows up only where it changed too.`;
}

/** A pull request comment: actions grouped under the feature they belong to. */
export function renderImpactComment(input: ImpactComment): string {
  const { document, deleted, topLevel = [], setup = [] } = input;
  const blocks = [HEADING];
  const topLines = [
    ...describeStillImported(input.stillImported ?? [], code),
    ...describeSetup(setup, document, code),
    ...describeTopLevel(topLevel, code),
    ...describeConfig(input.config ?? [], code),
  ];

  if (input.changed === 0) {
    blocks.push(describeNoFunctions(deleted.length > 0, topLines));
  } else {
    blocks.push(
      `${plural(input.files, 'file')} changed, touching ${plural(input.changed, 'function')}.`,
    );
    const hit = input.actions.flatMap((id) => {
      const action = document.actions.find((item) => item.id === id);
      return action ? [action] : [];
    });
    const groupOf = (featureId: string) =>
      document.features.find((item) => item.id === featureId)?.name ?? 'Other';

    const byFeature = new Map<string, string[]>();
    for (const action of hit.slice(0, MAX_ACTIONS)) {
      const group = groupOf(action.feature);
      byFeature.set(group, [
        ...(byFeature.get(group) ?? []),
        `- ${code(action.name)}${inViews(input.within?.[action.id], code)}`,
      ]);
    }
    for (const [name, lines] of byFeature) blocks.push(`**${code(name)}**\n${lines.join('\n')}`);

    const omitted = hit.slice(MAX_ACTIONS);
    if (omitted.length > 0) {
      const features = new Set(omitted.map((action) => groupOf(action.feature)));
      blocks.push(
        `and ${plural(omitted.length, 'more action')} in ${plural(features.size, 'feature')}.`,
      );
    }
    if (hit.length === 0) blocks.push('No known action runs the changed code.');
    blocks.push(
      ...describeUnmapped(
        withoutSetup(input.unmapped ?? [], setup),
        document,
        hit.length > 0,
        code,
      ),
      ...describeUncalled(input.uncalled ?? [], document, code),
    );
    const copies = describeCopies(input.copies ?? [], code);
    if (copies.length > 0) blocks.push(copies.map((line) => `- ${line}`).join('\n'));
    if (topLines.length > 0) blocks.push(topLines.join('\n'));
  }

  if (deleted.length > 0) blocks.push(deletedLine(deleted));
  return `${IMPACT_MARKER}\n${blocks.join('\n\n')}\n`;
}
