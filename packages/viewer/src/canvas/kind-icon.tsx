import type { CgraphNode } from '@clario/schema';
import type { ReactNode } from 'react';

type Kind = CgraphNode['kind'];

const SHAPES: Record<Kind, ReactNode> = {
  function: <path d="M9 4C6.5 4 7.5 9 5 12c2.5 3 1.5 8 4 8M15 4c2.5 0 1.5 5 4 8-2.5 3-1.5 8-4 8" />,
  method: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  callback: <path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6" />,
  constructor: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </>
  ),
  'module-init': <path d="M8 5v14l11-7z" />,
  external: (
    <>
      <path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" />
      <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
    </>
  ),
  dynamic: (
    <>
      <path d="m12 3 9 9-9 9-9-9z" />
      <path d="M10 10a2 2 0 1 1 3 1.7c-.7.4-1 .8-1 1.5" />
    </>
  ),
};

/** A 14px mark for what kind of function a node is, so it reads without the word. */
export function KindIcon({ kind }: { kind: Kind }) {
  return (
    <svg
      data-kind={kind}
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {SHAPES[kind]}
    </svg>
  );
}
