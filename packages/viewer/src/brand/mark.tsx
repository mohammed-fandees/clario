import { useId } from 'react';

interface MarkProps {
  size?: number;
  /** `small` is the solid-channel mark for 24px and below; `full` shows the filament. */
  variant?: 'small' | 'full';
  /** Draws the filament once, then lights the node. Only the full mark animates. */
  draw?: boolean;
}

const ARC = 'M17.21 6.605A7.5 7.5 0 1 0 17.21 17.395';

export function Mark({ size = 22, variant = 'small', draw = false }: MarkProps) {
  const id = useId();
  const channel = `${id}-channel`;
  const node = `${id}-node`;

  if (variant === 'small') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <mask id={channel} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
          <rect width="24" height="24" fill="#fff" />
          <circle cx="17.21" cy="17.395" r="4.6" fill="#000" />
        </mask>
        <path
          d={ARC}
          stroke="var(--text)"
          strokeWidth="3.6"
          strokeLinecap="round"
          mask={`url(#${channel})`}
        />
        <circle cx="17.21" cy="17.395" r="3.4" fill="var(--filament)" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={draw ? 'mark-draw' : undefined}
    >
      <mask id={channel} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <path d={ARC} stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <path d={ARC} stroke="#000" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="17.21" cy="17.395" r="4.1" fill="#000" />
      </mask>
      <mask id={node} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <rect width="24" height="24" fill="#fff" />
        <circle cx="17.21" cy="17.395" r="4.1" fill="#000" />
      </mask>
      <rect width="24" height="24" fill="var(--text)" mask={`url(#${channel})`} />
      <path
        className="mark-filament"
        d={ARC}
        pathLength={1}
        stroke="var(--filament)"
        strokeWidth="0.9"
        strokeLinecap="round"
        mask={`url(#${node})`}
      />
      <circle className="mark-node" cx="17.21" cy="17.395" r="2.9" fill="var(--filament)" />
    </svg>
  );
}
