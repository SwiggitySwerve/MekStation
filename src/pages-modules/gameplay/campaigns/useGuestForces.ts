import { useEffect, useRef } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import {
  campaignSnapshotFromMessage,
  connectStoredCampaignSyncTransport,
  getActiveCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { followCampaignSyncSeat } from '@/lib/campaign/coop/campaignSyncTransportSeat';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { readGuestCampaignAgain } from '@/stores/campaign/coopCampaignProjection';
import {
  bindGuestCampaignViews,
  guestForcesDiffer,
} from '@/stores/campaign/guestCampaignView';

/**
 * Keeps a guest's forces with the host's. The host's save arrives as a
 * snapshot that names the units of each force, its chosen commander and its
 * company, so a snapshot that differs in one of them makes this page read the
 * saved campaign again, as opening it does.
 * A guest from whom a private act was withheld is sent no later snapshot, so
 * the host's bare notice that the forces changed makes it read again too, and
 * so does a connection that is back after a drop, which may have missed one.
 * It listens on the campaign's live connection. When there is none, a guest
 * with a sign-in opens one here, which closes with the page: the dashboard
 * needs the first snapshot of a connection and would wait a minute for it on
 * one that is already open.
 */
export function useGuestForces(campaign: ICampaign | null): void {
  const session = campaign?.coopSession;
  const campaignId = campaign?.id;
  const matchId =
    session?.mode === 'guest' ? (getCoopMatchId(session) ?? null) : null;
  const playerId = matchId
    ? readCoopCampaignToken(matchId)?.playerId
    : undefined;
  const roomCode = session?.roomCode;
  const forces = useRef(campaign?.forces);
  forces.current = campaign?.forces;

  useEffect(() => {
    if (!matchId || !campaignId || !playerId) return undefined;
    // A page opened by its address has no connection until one is asked for.
    const shared = getActiveCampaignSyncTransport(matchId) !== null;
    const connection = connectStoredCampaignSyncTransport({
      expectedCampaignId: campaignId,
      matchId,
      role: 'guest',
      roomCode,
    });
    const stopFollowing = followCampaignSyncSeat(
      { matchId, campaignId, playerId, role: 'guest' },
      (transport) => {
        bindGuestCampaignViews(transport);
        const readAgain = (): void => void readGuestCampaignAgain(campaignId);
        const offReconnect = transport.onReconnecting?.((reconnecting) => {
          if (!reconnecting) readAgain();
        });
        const offFrame = transport.onFrame((message) => {
          if ('viewId' in message && message.viewId) return;
          if (message.kind === 'CampaignForcesChanged') {
            readAgain();
            return;
          }
          const state = campaignSnapshotFromMessage(message)?.payload.state;
          if (
            state?.campaignId === campaignId &&
            forces.current &&
            guestForcesDiffer(forces.current, state)
          )
            readAgain();
        });
        return () => {
          offFrame();
          offReconnect?.();
        };
      },
    );
    return () => {
      stopFollowing();
      if (!shared) connection?.close();
    };
  }, [campaignId, matchId, playerId, roomCode]);
}
