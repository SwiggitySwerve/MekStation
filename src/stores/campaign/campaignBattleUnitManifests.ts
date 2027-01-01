/**
 * Records a battle's launch manifest (T1) on the live campaign, keyed by
 * match id, when the session is created. It persists with the campaign so
 * an interactive battle finished days later, or after a restart, still
 * maps its player units to roster units when the outcome is applied.
 */

import {
  prunePendingBattleUnitManifests,
  type ICampaignBattleUnitManifestRecord,
} from '@/lib/campaign/battleUnitManifest';
import { logger } from '@/utils/logger';

import { launchManifestNow } from './campaignLaunchManifest';
import { useCampaignStore } from './useCampaignStore';

/**
 * Records the launch manifest for `matchId` as the campaign is now
 * (`launchManifestNow`). Also prunes manifests that aged out without
 * their battle producing an outcome. Returns false (and logs) when
 * the live campaign is not `campaignId`: the outcome then has no recorded
 * manifest and the apply takes the legacy path.
 */
export function recordCampaignBattleUnitManifest(
  record: ICampaignBattleUnitManifestRecord,
): boolean {
  const { campaignId, matchId } = record;
  // `useCampaignStore` is Zustand's lazy store accessor, not a React hook.
  // oxlint-disable-next-line react-hooks/rules-of-hooks
  const store = useCampaignStore();
  const state = store.getState();
  const campaign = state.campaign;
  const manifest = launchManifestNow(campaign, record);
  if (!campaign || !manifest) {
    logger.error(
      '[campaignBattleUnitManifests] No live campaign to record the launch manifest on.',
      {
        campaignId: campaignId ?? null,
        liveCampaignId: campaign?.id ?? null,
        matchId,
      },
    );
    return false;
  }
  const pendingMatchIds = new Set(
    [
      ...(campaign.pendingBattleOutcomes ?? []),
      ...state.pendingBattleOutcomes,
    ].map((outcome) => outcome.matchId),
  );
  const kept = prunePendingBattleUnitManifests(
    campaign.battleUnitManifests ?? {},
    {
      pendingMatchIds,
      asOf: campaign.currentDate,
    },
  );
  state.updateCampaign({
    battleUnitManifests: { ...kept, [matchId]: manifest },
  });
  return true;
}
