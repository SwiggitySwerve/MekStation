import { useEffect } from 'react';

import { toast } from '@/components/shared/Toast';
import { followCampaignSyncSeat } from '@/lib/campaign/coop/campaignSyncTransportSeat';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { PRIVATE_ACT_MESSAGE } from '@/lib/campaign/sync/campaignPrivateActs';
import {
  getCoopMatchId,
  type ICoopSession,
} from '@/types/campaign/CoopSession';

/**
 * Tells a guest, on whichever campaign page they are, that the game master
 * acted in private. It follows the page's live connection and opens none; a
 * guest without one finds the act in the Activity Log. Renders nothing.
 */
export function PrivateActWatcher({
  campaignId,
  coopSession,
}: {
  readonly campaignId: string;
  readonly coopSession?: ICoopSession;
}): null {
  const matchId =
    coopSession?.mode === 'guest' ? getCoopMatchId(coopSession) : undefined;

  useEffect(() => {
    const playerId = matchId && readCoopCampaignToken(matchId)?.playerId;
    if (!matchId || !playerId) return undefined;
    return followCampaignSyncSeat(
      { matchId, campaignId, playerId, role: 'guest' },
      (transport) =>
        transport.onFrame((message) => {
          if (message.kind !== 'GameMasterActed') return;
          toast({
            message: `${PRIVATE_ACT_MESSAGE}.`,
            variant: 'info',
            duration: 6000,
          });
        }),
    );
  }, [campaignId, matchId]);

  return null;
}
