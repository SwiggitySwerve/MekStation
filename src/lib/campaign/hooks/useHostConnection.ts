/**
 * Keeps the game master present in their co-op session while a page is open.
 *
 * The server pauses the session, and the battle with it, when the last
 * connection of the game master closes. A page opened by its address or
 * reloaded has none, so it opens one here with the stored sign-in and closes
 * it again when the page goes. Its mirror follows the same events as the
 * co-op page. An existing connection stays with the page that opened it.
 */
import { useEffect } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { bindHostCampaignMirror } from '@/components/campaign/coop/hostCampaignMirror';
import {
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { useHostsCoopSession } from '@/lib/campaign/hooks/useHostsCoopSession';
import { getCoopMatchId } from '@/types/campaign/CoopSession';

/** Pass no session id for anybody but the game master of the session. */
export function useHostConnection(
  campaignId: string | null | undefined,
  sessionId: string | null | undefined,
): void {
  useEffect(() => {
    if (!campaignId || !sessionId) return undefined;
    if (getActiveCampaignSyncTransport(sessionId)) return undefined;
    const connection = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId: sessionId,
      role: 'host',
    });
    if (!connection) return undefined;
    const mirror = bindHostCampaignMirror({
      campaignId,
      matchId: sessionId,
      transport: connection,
      reused: false,
    });
    return () => {
      connection.close();
      mirror.release();
    };
  }, [campaignId, sessionId]);
}

/**
 * The same for a page of a loaded campaign, when this browser hosts it. Not
 * for a page with the co-op surface: that one opens the connection itself and
 * needs its first snapshot.
 */
export function useCampaignHostConnection(
  campaign: ICampaign | null | undefined,
): void {
  const session = campaign?.coopSession;
  const hosts = useHostsCoopSession(session);
  useHostConnection(campaign?.id, hosts ? getCoopMatchId(session) : null);
}
