/**
 * Which co-op campaign sessions this browser knows the host has ended, and in
 * which the host ended only this player's access. The campaign sync transport
 * reports the server's word here, so the news holds whichever page is mounted
 * when it arrives (CoopSessionEndedWatcher acts on an ended session, the
 * guest's sync status shows an ended access).
 */

const ended = new Set<string>();
const accessEnded = new Set<string>();
const listeners = new Set<() => void>();

export function markCoopSessionEnded(matchId: string): void {
  if (ended.has(matchId)) return;
  ended.add(matchId);
  Array.from(listeners).forEach((listener) => listener());
}

export function hasCoopSessionEnded(matchId: string | undefined): boolean {
  return matchId !== undefined && ended.has(matchId);
}

/** Records whether the server refuses this player in the session. */
export function setCoopAccessEnded(matchId: string, next: boolean): void {
  if (accessEnded.has(matchId) === next) return;
  if (next) accessEnded.add(matchId);
  else accessEnded.delete(matchId);
  Array.from(listeners).forEach((listener) => listener());
}

export function hasCoopAccessEnded(matchId: string | undefined): boolean {
  return matchId !== undefined && accessEnded.has(matchId);
}

/** Called after either answer changes for any session; returns the stop. */
export function subscribeCoopSessionEnded(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function _resetEndedCoopSessionsForTest(): void {
  ended.clear();
  accessEnded.clear();
  listeners.clear();
}
