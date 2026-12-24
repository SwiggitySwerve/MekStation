import { useEffect, useState } from 'react';

import {
  lacksHostSession,
  requestHostSession,
} from '@/lib/campaign/coop/hostSessionHandover';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/**
 * True while this window waits for the host's sign-in from another window of
 * the browser (at most half a second, once per page load). The page shows the
 * campaign afterwards, so everything on it finds the sign-in when it mounts.
 */
export function useHostSessionHandover(
  coopSession: ICoopSession | undefined,
  isClient: boolean,
): boolean {
  const matchId =
    isClient && coopSession?.mode === 'host'
      ? getCoopMatchId(coopSession)
      : undefined;
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const waits =
    matchId !== undefined &&
    settledFor !== matchId &&
    lacksHostSession(matchId);

  useEffect(() => {
    if (!matchId) return;
    if (!waits) {
      // Signed in from the start: a sign-in dropped later is not asked for
      // here, or the page would go away under the host.
      setSettledFor(matchId);
      return;
    }
    let cancelled = false;
    void requestHostSession(matchId).then(() => {
      if (!cancelled) setSettledFor(matchId);
    });
    return () => {
      cancelled = true;
    };
  }, [matchId, waits]);

  return waits;
}
