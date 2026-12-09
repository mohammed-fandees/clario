export function Canvas({ message }: { message: string }) {
  return (
    <main
      aria-label="Execution path"
      className="canvas-grid relative col-start-2 row-start-2 grid place-items-center overflow-hidden bg-bg max-[900px]:col-start-auto max-[900px]:row-auto max-[900px]:h-[380px]"
    >
      <p className="m-0 px-6 text-center text-[13px] text-muted">{message}</p>
    </main>
  );
}
