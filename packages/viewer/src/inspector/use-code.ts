import type { HostBridge } from '@clario/host-bridge';
import type { SourceSpan } from '@clario/schema';
import { useEffect, useRef, useState } from 'react';
import { useBridge } from '../host/bridge-context.tsx';
import { type CodeToken, highlightLines } from './highlight.ts';
import { languageOf } from './language.ts';

export type CodeState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; startLine: number; lines: CodeToken[][] };

/**
 * The function's code with a line of context either side. Only a failed read is an error:
 * if highlighting fails the code still loaded, so it shows as plain lines.
 */
export async function loadCode(
  bridge: HostBridge,
  file: string,
  span: SourceSpan,
  highlight: typeof highlightLines = highlightLines,
): Promise<CodeState> {
  let snippet: Awaited<ReturnType<HostBridge['readSource']>>;
  try {
    snippet = await bridge.readSource({ file, span }, { context: 1 });
  } catch {
    return { status: 'error' };
  }
  const lines = await highlight(snippet.text, languageOf(file)).catch(() =>
    snippet.text.split('\n').map((text) => [{ text }]),
  );
  return { status: 'ready', startLine: snippet.startLine, lines };
}

export function useCode(file: string, span: SourceSpan): CodeState {
  const bridge = useBridge();
  const [done, setDone] = useState<{ key: string; state: CodeState } | null>(null);
  const key = `${file}:${span.join(',')}`;
  const latestSpan = useRef(span);
  latestSpan.current = span;

  useEffect(() => {
    let live = true;
    void loadCode(bridge, file, latestSpan.current).then((state) => {
      if (live) setDone({ key, state });
    });
    return () => {
      live = false;
    };
  }, [bridge, file, key]);

  return done?.key === key ? done.state : { status: 'loading' };
}
