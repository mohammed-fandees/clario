import type { SourceSpan } from '@clario/schema';
import { useEffect, useState } from 'react';
import { useBridge } from '../host/bridge-context.tsx';
import { type CodeToken, highlightLines } from './highlight.ts';
import { languageOf } from './language.ts';

export type CodeState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; startLine: number; lines: CodeToken[][] };

/** The function's code with a line of context either side, highlighted. */
export function useCode(file: string, span: SourceSpan): CodeState {
  const bridge = useBridge();
  const [done, setDone] = useState<{ key: string; state: CodeState } | null>(null);
  const key = `${file}:${span.join(',')}`;

  useEffect(() => {
    let live = true;
    bridge
      .readSource({ file, span }, { context: 1 })
      .then(async (snippet) => ({
        status: 'ready' as const,
        startLine: snippet.startLine,
        lines: await highlightLines(snippet.text, languageOf(file)),
      }))
      .catch((): CodeState => ({ status: 'error' }))
      .then((state) => {
        if (live) setDone({ key, state });
      });
    return () => {
      live = false;
    };
  }, [bridge, file, span, key]);

  return done?.key === key ? done.state : { status: 'loading' };
}
