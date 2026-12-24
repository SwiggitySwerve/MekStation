import { useEffect, useState } from 'react';

/**
 * What `Dialog` leaves to a co-op dialog, from mount to unmount: focus starts
 * on `initialRef`, and goes to `fallbackRef` on close when what opened the
 * dialog has left the page (the row a committed decision removed, typically).
 */
export function useDialogFocus(
  initialRef: React.RefObject<HTMLElement | null>,
  fallbackRef: React.RefObject<HTMLElement | null>,
): void {
  // Read during render: the dialog frame moves focus before any effect here.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    const fallback = fallbackRef;
    initialRef.current?.focus();
    return () => {
      if (!opener?.isConnected) fallback.current?.focus();
    };
    // Mount/unmount only: re-running this would re-steal focus mid-dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
