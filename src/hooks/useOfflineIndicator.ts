/**
 * Offline Indicator Hook
 *
 * Shows a persistent warning toast while the browser is offline, including
 * when the app starts offline, and replaces it with a short recovery toast
 * when the connection returns.
 *
 * @module hooks/useOfflineIndicator
 */

import { useEffect } from 'react';

import { useToast } from '@/components/shared/Toast';
import { isAtHomeDoor } from '@/utils/browserPage';

/**
 * Hook to detect and display offline/online status
 *
 * Owns at most one offline warning: duplicate offline events keep it, a
 * reconnect withdraws exactly that toast and announces recovery, and an online
 * event without a visible warning stays silent. Unmount removes the listeners
 * and the warning, so React strict mode's remount leaves a single toast.
 *
 */
export function useOfflineIndicator(pathname?: string): void {
  const { showToast, dismissToast } = useToast();

  // A hosted battle uses the page's own server and reports its actual
  // connection. Neither it nor a guest at the home door needs the internet.
  const localGame =
    pathname === '/multiplayer/lobby/[roomCode]' || isAtHomeDoor();
  useEffect(() => {
    // The packaged dashboard works offline. Settings reports the actual
    // download state, so a persistent browser toast would cover its controls.
    if (
      localGame ||
      ((pathname === '/' || pathname === '/settings') &&
        window.electronAPI?.miniatures)
    )
      return;
    let warningId: string | null = null;

    const handleOffline = () => {
      if (warningId !== null) return;
      warningId = showToast({
        message: 'No internet connection',
        variant: 'warning',
        duration: 0, // Persistent until back online
      });
    };

    const handleOnline = () => {
      if (warningId === null) return;
      dismissToast(warningId);
      warningId = null;
      showToast({
        message: 'Back online',
        variant: 'success',
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // An offline cold start fires no event, so read the current state.
    if (!navigator.onLine) handleOffline();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (warningId !== null) dismissToast(warningId);
    };
  }, [showToast, dismissToast, localGame, pathname]);
}
