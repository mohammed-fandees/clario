import {
  assembleGraph,
  type CallSite,
  type Graph,
  type LanguageAdapter,
  type ProjectInput,
} from '@clario/core';
import { jsAdapter } from '@clario/lang-js';

/** Every language Clario reads. The rest of the CLI only asks this list. */
export const LANGUAGES: readonly LanguageAdapter[] = [jsAdapter];

/** The language of a file, by its extension; undefined for one Clario doesn't read. */
export const adapterOf = (
  file: string,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): LanguageAdapter | undefined =>
  languages.find(({ extensions }) => extensions.some((extension) => file.endsWith(extension)));

export interface Analyzed {
  graph: Graph;
  calls: CallSite[];
  exported: Record<string, Record<string, string>>;
  programs: string[];
  active: string[];
}

/** Reads each file with the adapter of its language and puts the results in one graph. */
export function analyzeFiles(
  input: ProjectInput,
  languages: readonly LanguageAdapter[] = LANGUAGES,
): Analyzed {
  const results = languages.flatMap((language) => {
    const files = input.files.filter((file) => adapterOf(file, languages) === language);
    return files.length > 0 ? [language.analyze({ ...input, files })] : [];
  });
  return {
    graph: assembleGraph(results),
    calls: results.flatMap((result) => result.calls),
    exported: Object.assign({}, ...results.map((result) => result.exported ?? {})),
    programs: results.flatMap((result) => result.programs ?? []),
    active: results.flatMap((result) => result.active ?? []),
  };
}
