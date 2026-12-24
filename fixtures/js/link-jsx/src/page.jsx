import { Dialog, Field, Passive } from './dialog.jsx';
import { Icon } from 'icons';
import { Legacy } from './legacy.jsx';

function save() {}
function rename() {}
function track() {}

export function Page({ items, ready }) {
  const close = () => track();
  return (
    <main onClick={track}>
      <Dialog title="Edit" onSave={save} onClose={close}>
        <Field onRename={ready ? rename : undefined} />
      </Dialog>
      {items.map((item) => (
        <Row key={item.id} item={item} />
      ))}
      <Passive onNever={save} />
      <Icon onClick={() => track()} />
      <Legacy />
    </main>
  );
}

function Row({ item }) {
  return <li>{item.name}</li>;
}

export function Other() {
  return <Dialog onSave={rename} actions={{ undo: track }} />;
}
