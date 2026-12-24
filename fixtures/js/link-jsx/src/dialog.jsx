export function Dialog({ title, onSave, onClose: close, children }) {
  return (
    <section>
      <h1>{title}</h1>
      <button onClick={() => onSave(title)}>Save</button>
      <button onClick={close}>Close</button>
      {children}
    </section>
  );
}

export function Field(props) {
  return <input onBlur={() => props.onRename('x')} />;
}

export function Passive() {
  return null;
}

export function Orphan({ onGone }) {
  onGone();
  return null;
}
