import type { HighlighterCore } from 'shiki/core';
import type { CodeLanguage } from './language.ts';

export interface CodeToken {
  text: string;
  /** A `var(--code-…)` colour from the page palette. Absent for plain text. */
  color?: string;
}

const THEME = 'clario';
let highlighter: Promise<HighlighterCore> | undefined;

/** Shiki and the grammars load on first use, so the shell never waits for them. */
function load(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore, createCssVariablesTheme }, { createJavaScriptRegexEngine }] =
      await Promise.all([import('shiki/core'), import('shiki/engine/javascript')]);
    const theme = createCssVariablesTheme({
      name: THEME,
      variablePrefix: '--code-',
      variableDefaults: {},
      fontStyle: false,
    });
    return createHighlighterCore({
      themes: [theme],
      langs: [
        import('shiki/langs/javascript.mjs'),
        import('shiki/langs/jsx.mjs'),
        import('shiki/langs/typescript.mjs'),
        import('shiki/langs/tsx.mjs'),
      ],
      engine: createJavaScriptRegexEngine(),
    });
  })().catch((error: unknown) => {
    highlighter = undefined;
    throw error;
  });
  return highlighter;
}

/** One entry per line of `text`; each line is a run of tokens that join back to it. */
export async function highlightLines(
  text: string,
  language: CodeLanguage | undefined,
): Promise<CodeToken[][]> {
  if (!language) return text.split('\n').map((line) => [{ text: line }]);
  const { tokens } = (await load()).codeToTokens(text, { lang: language, theme: THEME });
  return tokens.map((line) =>
    line.map((token) =>
      token.color ? { text: token.content, color: token.color } : { text: token.content },
    ),
  );
}
