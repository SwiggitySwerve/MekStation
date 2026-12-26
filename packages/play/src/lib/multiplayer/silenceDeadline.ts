import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  SOCKET_OPEN_TIMEOUT_MS,
} from '@/types/multiplayer/Protocol';

import { onBrowserReturn } from './reconnector';

/**
 * How the match and campaign clients notice a server socket that stopped
 * answering without closing: `onSilent` runs `limitMs` after this
 * call unless the returned cancel runs first, and each client cancels and
 * starts again on every inbound frame. A tab whose timers were frozen runs
 * `onSilent` late, on waking; the next socket gets a full deadline of its own.
 * When the browser comes back online or the tab becomes visible, two missed
 * server heartbeats are enough.
 */
export function startSilenceDeadline(
  onSilent: () => void,
  limitMs: number = HEARTBEAT_TIMEOUT_MS,
): () => void {
  const startedAt = Date.now();
  const cancel = (): void => {
    clearTimeout(timer);
    stopListening();
  };
  const silent = (): void => {
    cancel();
    onSilent();
  };
  const timer = setTimeout(silent, limitMs);
  const stopListening = onBrowserReturn(() => {
    if (Date.now() - startedAt > 2 * HEARTBEAT_INTERVAL_MS) silent();
  });
  return cancel;
}

/**
 * The same for a socket that was just created and has not opened yet. A browser
 * can leave one connecting for minutes when the network changes under it.
 */
export const startOpenDeadline = (onSilent: () => void): (() => void) =>
  startSilenceDeadline(onSilent, SOCKET_OPEN_TIMEOUT_MS);
