import type { SourceSpan } from '@clario/schema';
import { ProgressBar } from '../shell/progress-bar.tsx';
import { useCode } from './use-code.ts';

interface CodeViewProps {
  file: string;
  span: SourceSpan;
  /** Lines where the function calls on along the path. */
  callLines: ReadonlySet<number>;
}

export function CodeView({ file, span, callLines }: CodeViewProps) {
  const code = useCode(file, span);

  if (code.status === 'loading') {
    return (
      <div className="flex flex-col gap-2 text-[13px] text-muted">
        <p className="m-0">Loading code…</p>
        <ProgressBar label="Loading code" className="appear-late w-40" />
      </div>
    );
  }
  if (code.status === 'error') {
    return <p className="m-0 text-[13px] text-muted">Couldn't load this code.</p>;
  }

  return (
    <pre className="m-0 overflow-auto rounded-lg border border-line bg-code py-2.5 text-[12px] leading-[1.7]">
      <code className="inline-block min-w-full font-mono">
        {code.lines.map((tokens, i) => {
          const line = code.startLine + i;
          const call = callLines.has(line);
          const inside = line >= span[0] && line <= span[2];
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: lines are positions in a fixed snippet.
              key={i}
              data-code-line={line}
              data-call={call}
              data-in={inside}
              className={`flex whitespace-pre border-l-2 pr-4 ${
                call ? 'border-filament bg-filament-soft' : 'border-transparent'
              } ${inside ? '' : 'opacity-55'}`}
            >
              <b className="inline-block w-10 flex-none select-none pr-3 text-right font-normal text-muted">
                {line}
              </b>
              <span>
                {tokens.map((token, t) => (
                  <span
                    // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positions in a line.
                    key={t}
                    data-token
                    {...(token.color ? { style: { color: token.color } } : {})}
                  >
                    {token.text}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </code>
    </pre>
  );
}
