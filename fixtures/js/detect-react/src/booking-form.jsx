import { useCallback, useEffect, useState } from 'react';
import { createBooking } from './api.js';

export function BookingForm() {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);

  const load = useCallback(() => readDraft(), []);
  const submit = useCallback(async () => {
    await createBooking({ name });
  }, [name]);
  const reset = useCallback(() => clearDraft(), []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <form onSubmit={submit}>
      <input onChange={(event) => setName(event.target.value)} />
      <button onClick={() => setOpen(!open)}>More</button>
      <Dialog onConfirm={reset} />
    </form>
  );
}

function Dialog({ onConfirm }) {
  return <button onClick={onConfirm}>OK</button>;
}

function readDraft() {}
function clearDraft() {}
