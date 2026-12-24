const SAMPLES = [
  { label: 'Certain', dash: undefined, color: 'var(--muted)' },
  { label: 'Likely', dash: '8 5', color: 'var(--muted)' },
  { label: 'Guess or noise', dash: '1 6', color: 'var(--muted)' },
  { label: 'Unknown target', dash: '1 6', color: 'var(--danger)' },
] as const;

export function Legend() {
  return (
    <ul className="absolute bottom-3 right-3 m-0 flex list-none flex-col gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] text-muted">
      {SAMPLES.map(({ label, dash, color }) => (
        <li key={label} className="flex items-center gap-2">
          <svg width="26" height="6" aria-hidden="true">
            <line
              x1="1"
              y1="3"
              x2="25"
              y2="3"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              {...(dash ? { strokeDasharray: dash } : {})}
            />
          </svg>
          {label}
        </li>
      ))}
    </ul>
  );
}
