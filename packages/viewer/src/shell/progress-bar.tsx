interface ProgressBarProps {
  /** What is going on, for a screen reader. */
  label: string;
  /** Whole percents done; left out when there is no telling, and the bar just keeps moving. */
  percent?: number | undefined;
  className?: string;
}

export function ProgressBar({ label, percent, className = '' }: ProgressBarProps) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={`h-1 overflow-hidden rounded-full bg-line ${className}`}
    >
      <div
        className={`h-full w-full origin-left rounded-full bg-(--current) ${percent === undefined ? 'progress-unknown' : 'transition-transform duration-(--dur-fast)'}`}
        style={percent === undefined ? undefined : { transform: `scaleX(${percent / 100})` }}
      />
    </div>
  );
}
