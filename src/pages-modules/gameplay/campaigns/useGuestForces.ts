import { useEffect, useRef } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { projectForceCommand } from '@/lib/campaign/coop/campaignAuthoritativeState';
import { campaignSnapshotFromMessage } from '@/lib/campaign/coop/campaignSyncTransport';
import { followCampaignSyncSeat } from '@/lib/campaign/coop/campaignSyncTransportSeat';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { getCoopMatchId } from '@/lib/campaign/coop/coopRuntimeSession';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

/** Whether the host's forces, or the units in them, differ from these. */
function forcesDiffer(
  forces: ICampaign['forces'],
  forceUnits: ICampaignAuthoritativeState['forceUnits'],
): boolean {
  const told = Object.entries(forceUnits ?? {});
  // A checkpoint from before forces were shared says nothing about them.
  if (told.length === 0) return false;
  return (
    told.length !== forces.size ||
    told.some(([id, unitIds]) => {
      const held = forces.get(id)?.unitIds;
      return (
        held?.length !== unitIds.length ||
        unitIds.some((unitId) => !held.includes(unitId))
      );
    })
  );
}

/** Whether the host's commanders or companies differ from these. */
function commandDiffers(
  forces: ICampaign['forces'],
  told: ICampaignAuthoritativeState['forceCommand'],
): boolean {
  // A state that does not carry command says nothing about it.
  if (!told) return false;
  const held = projectForceCommand(forces);
  return Object.keys({ ...held, ...told }).some(
    (id) =>
      held[id]?.commanderId !== told[id]?.commanderId ||
      held[id]?.parentForceId !== told[id]?.parentForceId,
  );
}

/**
 * Keeps a guest's forces with the host's. The host's save arrives as a
 * snapshot that names the units of each force, its chosen commander and its
 * company, so a snapshot that differs in one of them makes this page read the
 * saved campaign again, as opening it does.
 * It listens on the campaign's live connection and never opens one.
 */
export function useGuestForces(campaign: ICampaign | null): void {
  const session = campaign?.coopSession;
  const campaignId = campaign?.id;
  const matchId =
    session?.mode === 'guest' ? (getCoopMatchId(session) ?? null) : null;
  const playerId = matchId
    ? readCoopCampaignToken(matchId)?.playerId
    : undefined;
  const forces = useRef(campaign?.forces);
  forces.current = campaign?.forces;

  useEffect(() => {
    if (!matchId || !campaignId || !playerId) return undefined;
    return followCampaignSyncSeat(
      { matchId, campaignId, playerId, role: 'guest' },
      (transport) =>
        transport.onFrame((message) => {
          const state = campaignSnapshotFromMessage(message)?.payload.state;
          if (
            state?.campaignId === campaignId &&
            forces.current &&
            (forcesDiffer(forces.current, state.forceUnits) ||
              commandDiffers(forces.current, state.forceCommand))
          )
            void useCampaignPersistenceStore
              .getState()
              .loadCampaign(campaignId);
        }),
    );
  }, [campaignId, matchId, playerId]);
}
