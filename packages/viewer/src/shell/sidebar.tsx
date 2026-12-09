import type { GraphIndex } from '../data/graph.ts';

export function Sidebar({ index }: { index: GraphIndex }) {
  const { features, stats } = index.document;

  return (
    <aside
      aria-label="Features and actions"
      className="col-start-1 row-span-2 row-start-2 flex flex-col overflow-hidden border-r border-line bg-surface max-[900px]:col-start-auto max-[900px]:row-auto max-[900px]:border-r-0 max-[900px]:border-b"
    >
      <div className="flex items-center justify-between px-4 pt-3.5 pb-1 font-semibold">
        Features
        <span className="font-mono text-xs font-normal text-muted">{features.length}</span>
      </div>
      <ul className="m-0 flex-1 list-none overflow-auto px-2 pt-1 pb-3 max-[900px]:max-h-44">
        {features.map((feature) => (
          <li key={feature.id} className="flex items-center gap-2 rounded-[7px] px-2 py-[7px]">
            <span>
              {feature.name} <span className="text-muted">({feature.actions.length})</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="truncate border-t border-line px-3.5 py-2.5 font-mono text-xs text-muted max-[900px]:hidden">
        {stats.nodes} functions · {stats.edges} calls
      </div>
    </aside>
  );
}
