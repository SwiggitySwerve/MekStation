import { useEffect } from 'react';

import { trapFocus } from '@/utils/accessibility';

/**
 * Keyboard behaviour of a co-op dialog, from mount to unmount: focus starts
 * on `initialRef`, stays inside `dialogRef`, Escape cancels, and focus goes
 * back to what opened the dialog - or to `fallbackRef` when that has left
 * the page.
 */
export function useDialogFocus({
  dialogRef,
  initialRef,
  fallbackRef,
  onCancel,
}: {
  readonly dialogRef: React.RefObject<HTMLElement | null>;
  readonly initialRef: React.RefObject<HTMLElement | null>;
  readonly fallbackRef: React.RefObject<HTMLElement | null>;
  readonly onCancel: () => void;
}): void {
  useEffect(() => {
    // Plain locals, not refs. The effect runs once, so the closure already
    // carries these to cleanup - and reading `someRef.current` inside a
    // cleanup is the unreliable pattern the hooks lint warns about, since
    // the ref can point somewhere else by the time cleanup runs.
    const opener = document.activeElement;
    const fallback = fallbackRef;
    const dialog = dialogRef.current;
    initialRef.current?.focus();
    const release = dialog ? trapFocus(dialog) : null;

    // Escape lives on the document, matching the two shipped modals: the
    // dialog body is not focusable, so a container-scoped listener would
    // miss the key whenever focus sat on a button inside.
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKey);

    return () => {
      release?.();
      document.removeEventListener('keydown', handleKey);
      // The opener is preferred; when it has left the document - the usual
      // case after a decision commits and its row disappears - fall back to
      // the surface, which is made programmatically focusable for this.
      if (opener instanceof HTMLElement && document.contains(opener)) {
        opener.focus();
        return;
      }
      fallback.current?.focus();
    };
    // Mount/unmount only: re-running this would re-steal focus mid-dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
