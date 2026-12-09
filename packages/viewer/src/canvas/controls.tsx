import type { ReactNode } from 'react';

const BUTTON =
  'grid h-8 w-8 cursor-pointer place-items-center bg-surface text-muted transition-colors duration-(--dur-fast) hover:bg-raised hover:text-text focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(color:--current)';

function Control({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={BUTTON}>
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}

interface CanvasControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}

export function CanvasControls({ onZoomIn, onZoomOut, onFit }: CanvasControlsProps) {
  return (
    <div className="absolute bottom-3 left-3 flex flex-col divide-y divide-line overflow-hidden rounded-lg border border-line">
      <Control label="Zoom in" onClick={onZoomIn}>
        <path d="M12 5v14M5 12h14" />
      </Control>
      <Control label="Zoom out" onClick={onZoomOut}>
        <path d="M5 12h14" />
      </Control>
      <Control label="Fit to screen" onClick={onFit}>
        <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
      </Control>
    </div>
  );
}
