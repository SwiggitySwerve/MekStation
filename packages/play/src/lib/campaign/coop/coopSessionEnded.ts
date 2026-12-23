/**
 * Which co-op campaign sessions this browser knows the host has ended. The
 * campaign sync transport reports the server's word here, so the news holds
 * whichever page is mounted when it arrives (CoopSessionEndedWatcher acts on
 * it).
 */

const ended = new Set<string>();
const listeners = new Set<() => void>();

export function markCoopSessionEnded(matchId: string): void {
  if (ended.has(matchId)) return;
  ended.add(matchId);
  Array.from(listeners).forEach((listener) => listener());
}

export function hasCoopSessionEnded(matchId: string | undefined): boolean {
  return matchId !== undefined && ended.has(matchId);
}

export function subscribeCoopSessionEnded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function _resetEndedCoopSessionsForTest(): void {
  ended.clear();
  listeners.clear();
}
