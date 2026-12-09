import { useEffect } from 'react';
import { useViewerStore } from './context.tsx';
import { isEditableTarget, keyCommand } from './keys.ts';

/** Page-wide keys. Fields handle their own Escape, so it is only ours outside them. */
export function useShortcuts(): void {
  const store = useViewerStore();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = keyCommand(event);
      if (command === 'focus-search') {
        event.preventDefault();
        store.getState().requestSearchFocus();
      } else if (command === 'next' || command === 'previous') {
        event.preventDefault();
        store.getState().stepBy(command === 'next' ? 1 : -1);
      } else if (command === 'toggle-play') {
        event.preventDefault();
        store.getState().togglePlay();
      } else if (command === 'open-editor') {
        store.getState().requestOpenEditor();
      } else if (command === 'escape' && !isEditableTarget(event.target)) {
        const { selectedNodeId, selectNode, selectAction } = store.getState();
        if (selectedNodeId) selectNode(null);
        else selectAction(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [store]);
}
