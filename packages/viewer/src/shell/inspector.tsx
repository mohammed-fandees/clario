export function Inspector({ message }: { message: string }) {
  return (
    <aside
      aria-label="Inspector"
      className="col-start-3 row-span-2 row-start-2 overflow-auto border-l border-line bg-surface max-[900px]:col-start-auto max-[900px]:row-auto max-[900px]:border-l-0"
    >
      <p className="m-0 px-4 py-4 text-[13px] text-muted">{message}</p>
    </aside>
  );
}
