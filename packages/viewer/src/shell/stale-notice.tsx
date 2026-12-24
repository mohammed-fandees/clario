import { useState } from 'react';
import { useViewer } from '../state/context.tsx';

const COMMAND = 'npx clario scan';
const MAX_LISTED = 8;

function Files({ title, files }: { title: string; files: readonly string[] }) {
  if (files.length === 0) return null;
  const more = files.length - MAX_LISTED;
  return (
    <section>
      <h3 className="m-0 mb-1 text-[12px] font-medium text-muted">{title}</h3>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-[12px]">
        {files.slice(0, MAX_LISTED).map((file) => (
          <li key={file} className="wrap-anywhere">
            {file}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="m-0 mt-1 text-[12px] text-muted">and {more} more</p>}
    </section>
  );
}

/** Says that the code moved on since the map was made, what changed, and how to catch up. */
export function StaleNotice() {
  const status = useViewer((state) => state.mapStatus);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const count = status ? status.changed.length + status.added.length + status.removed.length : 0;
  if (!status || count === 0) return null;

  const copy = () => {
    navigator.clipboard.writeText(COMMAND).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <div className="relative flex-none">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setCopied(false);
        }}
        className="flex h-8 items-center gap-2 rounded-lg border border-line bg-filament-soft px-2.5 text-[13px] text-filament-text transition-colors duration-(--dur-fast) hover:border-filament"
      >
        <span aria-hidden="true" className="size-1.5 flex-none rounded-full bg-filament" />
        {count} {count === 1 ? 'file' : 'files'} changed since the scan
      </button>
      {open && (
        <div className="absolute top-10 right-0 z-30 flex w-80 flex-col gap-3 rounded-xl border border-line bg-surface p-4 text-[13px] shadow-lg">
          <p className="m-0 text-pretty">
            The map shows the code as it was. Paths and line numbers may be off.
          </p>
          <div className="flex max-h-72 flex-col gap-3 overflow-auto">
            <Files title="Edited" files={status.changed} />
            <Files title="New" files={status.added} />
            <Files title="Deleted" files={status.removed} />
          </div>
          <div>
            <p className="m-0 mb-1.5 text-muted">
              Run this in the project folder. The map updates here by itself.
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-line bg-code py-1 pr-1 pl-3">
              <code className="flex-1 font-mono text-[12.5px]">{COMMAND}</code>
              <button
                type="button"
                onClick={copy}
                className="rounded-md px-2 py-1 text-[12px] text-muted transition-colors duration-(--dur-fast) hover:bg-raised hover:text-text"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
