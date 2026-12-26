import { useEffect, useState } from 'react';

import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';

import { RECONNECT_MAX_MS } from '@/types/multiplayer/Protocol';

import { guestSeat } from './homeDoorIdentity';

/**
 * A browser cannot read a refused WebSocket handshake. Ask the door over
 * HTTP while the socket retries, leaving the socket and its orders intact.
 * Only an expired sign-in needs replacing. The room code may have changed
 * to the match id since launch, but the match and player must both agree.
 */
export function useGuestReconnect({
  checking,
  matchId,
  playerId,
  onRenew,
}: {
  readonly checking: boolean;
  readonly matchId: string | undefined;
  readonly playerId: string | undefined;
  readonly onRenew?: (auth: MultiplayerTokenState) => void;
}): 'waiting' | 'refused' | null {
  const [problem, setProblem] = useState<'waiting' | 'refused' | null>(null);
  useEffect(() => {
    if (!checking || !matchId || !playerId) {
      setProblem(null);
      return;
    }
    let attempt: AbortController | undefined;
    const check = async () => {
      attempt?.abort();
      attempt = new AbortController();
      const { signal } = attempt;
      try {
        const seat = await guestSeat(signal);
        if (signal.aborted) return;
        if (
          !seat ||
          seat.matchId !== matchId ||
          seat.token.playerId !== playerId
        ) {
          setProblem('refused');
          return;
        }

        onRenew?.({
          token: seat.token,
          wireToken: seat.wireToken,
          displayName: seat.displayName,
        });
      } catch {
        // The host may still be restarting.
      }
    };
    void check();
    const timer = setInterval(() => {
      // Even an unreachable host gives the guest a way out after the quick tries.
      setProblem((previous) => previous ?? 'waiting');
      void check();
    }, RECONNECT_MAX_MS);
    return () => {
      clearInterval(timer);
      attempt?.abort();
    };
  }, [checking, matchId, playerId, onRenew]);
  return checking ? problem : null;
}
