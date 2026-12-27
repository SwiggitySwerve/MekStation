/**
 * Watches the P2P awareness roster and records when a peer is gone. It writes
 * the SAME store field as `useP2PReconnectSession`'s cold-start reconnect
 * timeout, so the gate has one thing to read.
 */

import { useEffect } from 'react';

import type { IGameSessionAwarenessState } from '@/lib/p2p/gameSessionRoles';

import {
  deriveLocalMatchStatusFromAwareness,
  getGameSessionAwarenessStates,
} from '@/lib/p2p/gameSessionRoles';
import { useSyncRoomStore } from '@/lib/p2p/useSyncRoomStore';
import { useGameplayStore } from '@/stores/useGameplayStore';

import { deriveReconnectRoomCode } from './useP2PReconnectSession';
import { defaultGetLocalPeerId } from './useP2PReconnectSession.defaults';

/** How often the roster is re-read; awareness events are unreliable. */
const PEER_POLL_INTERVAL_MS = 1000;

export interface IUseP2PPeerPresenceOptions {
  readonly getPeers?: () => readonly IGameSessionAwarenessState[];
  readonly getLocalPeerId?: () => string | null;
  readonly pollIntervalMs?: number;
}

/**
 * Poll the awareness roster for this match and keep the gameplay
 * store's local match status current.
 *
 * A non-P2P match id is a local battle: there are no peers to lose, so
 * the hook does not poll and does not write. That is the single-player
 * carve-out at its source rather than a special case further down.
 */
export function useP2PPeerPresence(
  matchId: string | null,
  options: IUseP2PPeerPresenceOptions = {},
): void {
  const getPeers = options.getPeers;
  const getLocalPeerId = options.getLocalPeerId;
  const pollIntervalMs = options.pollIntervalMs ?? PEER_POLL_INTERVAL_MS;

  // Match lifetime is independent of polling callbacks and cadence. Restarting
  // a poll must never clear a terminal match status.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!matchId || deriveReconnectRoomCode(matchId) === null) return;
    return () => useGameplayStore.getState().resetLocalMatchStatus();
  }, [matchId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!matchId || deriveReconnectRoomCode(matchId) === null) return;

    const readPeers = getPeers ?? defaultGetPeers;
    const readLocalPeerId = getLocalPeerId ?? defaultGetLocalPeerId;
    let previous: readonly IGameSessionAwarenessState[] = [];

    const sample = (): void => {
      const current = readPeers();
      const status = deriveLocalMatchStatusFromAwareness(
        previous,
        current,
        readLocalPeerId(),
      );
      previous = current;
      // `null` means "the roster says nothing about the local peer" -
      // it is not an answer, and overwriting a real status with a
      // guess is how a gate starts lying.
      if (status !== null) {
        useGameplayStore.getState().setLocalMatchStatus(status);
      }
    };

    // Sample once at mount so `previous` is the real roster rather than
    // an empty one. Without it the first poll compares "nobody" against
    // "everybody" and reports a join, and the first real DEPARTURE is
    // the second poll - a whole interval of commands issued into a
    // match the peer already left.
    //
    // A mount where the peer is ALREADY absent writes nothing: the
    // roster shows no departure, only an absence, and that case belongs
    // to `useP2PReconnectSession`'s timeout. Guessing here would race
    // that hook to write the same field from less information.
    sample();
    const interval = setInterval(sample, pollIntervalMs);
    return () => clearInterval(interval);
  }, [matchId, getPeers, getLocalPeerId, pollIntervalMs]);
}

function defaultGetPeers(): readonly IGameSessionAwarenessState[] {
  const awareness =
    useSyncRoomStore.getState().activeRoom?.webrtcProvider.awareness;
  return awareness
    ? getGameSessionAwarenessStates(awareness)
    : getGameSessionAwarenessStates();
}
