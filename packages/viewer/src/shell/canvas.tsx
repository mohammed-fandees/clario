interface CanvasProps {
  /** The chosen action, once there is one. */
  action?: { name: string; steps: number; functions: number } | undefined;
}

export function Canvas({ action }: CanvasProps) {
  return (
    <main
      aria-label="Execution path"
      className="canvas-grid relative col-start-2 row-start-2 grid place-items-center overflow-hidden bg-bg max-[900px]:h-[380px]"
    >
      {action ? (
        <div className="flex flex-col items-center gap-1 px-6 text-center">
          <p className="m-0 font-mono text-[15px] font-medium">{action.name}</p>
          <p className="m-0 text-[13px] text-muted">
            {action.steps} {action.steps === 1 ? 'step' : 'steps'} · {action.functions}{' '}
            {action.functions === 1 ? 'function' : 'functions'}
          </p>
        </div>
      ) : (
        <p className="m-0 px-6 text-center text-[13px] text-muted">
          Pick an action to light its path.
        </p>
      )}
    </main>
  );
}
