import { useRouter } from 'next/router';
import { useEffect, useSyncExternalStore } from 'react';

import { toast } from '@/components/shared/Toast';
import {
  hasCoopSessionEnded,
  subscribeCoopSessionEnded,
} from '@/lib/campaign/coop/coopSessionEnded';
import { leaveEndedCoopSession } from '@/stores/campaign/coopSessionActions';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/**
 * Takes this player out of a co-op session the host has ended, on whichever
 * campaign page they are: a guest goes to the campaign list, the host stays
 * and plays on alone. Renders nothing.
 */
export function CoopSessionEndedWatcher({
  coopSession,
}: {
  readonly coopSession?: ICoopSession;
}): null {
  const { push } = useRouter();
  const matchId = getCoopMatchId(coopSession);
  const isGuest = coopSession?.mode === 'guest';
  const ended = useSyncExternalStore(
    subscribeCoopSessionEnded,
    () => hasCoopSessionEnded(matchId),
    () => false,
  );

  useEffect(() => {
    if (!ended || !matchId) return;
    toast({
      message: isGuest
        ? 'The host ended this co-op session. The campaign is saved with the host, who can start a new session and share its room code.'
        : 'The co-op session has ended. The campaign is saved: play on alone, or host it again.',
      variant: 'info',
      duration: 10000,
    });
    void (async () => {
      // Away from the campaign's page first, so it never shows the guest a
      // missing campaign.
      if (isGuest) await push('/gameplay/campaigns');
      await leaveEndedCoopSession(matchId);
    })();
    // `push` changes identity with the route; the news is handled once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, isGuest, matchId]);

  return null;
}
