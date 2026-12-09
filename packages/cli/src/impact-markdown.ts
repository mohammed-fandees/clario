import type { CgraphDocument } from '@clario/schema';

/** The hidden first line the GitHub Action looks for, to edit its own comment instead of adding another. */
export const IMPACT_MARKER = '<!-- clario-impact -->';

const HEADING = '## Clario impact';

export interface ImpactComment {
  document: CgraphDocument;
  files: number;
  changed: number;
  actions: readonly string[];
  deleted: readonly string[];
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const code = (text: string): string => `\`${text.replaceAll('`', "'")}\``;

function deletedLine(deleted: readonly string[]): string {
  const files = deleted.map(code).join(', ');
  const noun = deleted.length === 1 ? 'deleted file' : 'deleted files';
  const pronoun = deleted.length === 1 ? 'it' : 'them';
  return `Couldn't map ${deleted.length} ${noun}: ${files}. Code that used ${pronoun} shows up only where it changed too.`;
}

/** A pull request comment: actions grouped under the feature they belong to. */
export function renderImpactComment(input: ImpactComment): string {
  const { document, actions, deleted } = input;
  const blocks = [HEADING];

  if (input.changed === 0) {
    blocks.push('No functions changed, so no actions are affected.');
  } else {
    blocks.push(
      `${plural(input.files, 'file')} changed, touching ${plural(input.changed, 'function')}.`,
    );
    const byFeature = new Map<string, string[]>();
    for (const id of actions) {
      const action = document.actions.find((item) => item.id === id);
      if (!action) continue;
      const feature = document.features.find((item) => item.id === action.feature);
      const group = feature?.name ?? 'Other';
      byFeature.set(group, [...(byFeature.get(group) ?? []), `- ${code(action.name)}`]);
    }
    for (const [name, lines] of byFeature) blocks.push(`**${name}**\n${lines.join('\n')}`);
    if (byFeature.size === 0) blocks.push('No actions run the changed code.');
  }

  if (deleted.length > 0) blocks.push(deletedLine(deleted));
  return `${IMPACT_MARKER}\n${blocks.join('\n\n')}\n`;
}
