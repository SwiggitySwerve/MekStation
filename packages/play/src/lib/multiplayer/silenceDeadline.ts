import { HEARTBEAT_TIMEOUT_MS } from '@/types/multiplayer/Protocol';

/**
 * How the match and campaign clients notice a server socket that stopped
 * answering without closing: `onSilent` runs HEARTBEAT_TIMEOUT_MS after this
 * call unless the returned cancel runs first, and each client cancels and
 * starts again on every inbound frame. A tab whose timers were frozen runs
 * `onSilent` late, on waking; the next socket gets a full deadline of its own.
 */
export function startSilenceDeadline(onSilent: () => void): () => void {
  const timer = setTimeout(onSilent, HEARTBEAT_TIMEOUT_MS);
  return () => clearTimeout(timer);
}
