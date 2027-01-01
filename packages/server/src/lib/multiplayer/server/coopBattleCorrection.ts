/**
 * Corrects a battle a co-op campaign has counted. The going back is the one
 * every campaign uses (`campaignBattleCorrection.ts`); here it runs under the
 * live host's lock, so the players receive the earlier state as a snapshot,
 * and the corrected result is counted at once by the ordinary settlement.
 */
import type { CampaignSaveResult } from '@/services/campaignPersistence/CampaignPersistenceService';

import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import {
  correctCountedBattle,
  type ICorrectBattleRequest,
} from '@/lib/campaign/battle/campaignBattleCorrection';
import { isBattleOutcomeApplied } from '@/lib/campaign/processors/planBattleOutcome';
import {
  findMatchMeta,
  type IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { hostMayWrite } from '@/services/campaignPersistence/CampaignSessionParticipantStore';

import type { ICampaignHostRegistryEntry } from './CampaignHostRegistry';

import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { settleCoopMission } from './coopBattleSettlement';
import { readCoopMissionOutcome } from './coopMissionOutcome';

/**
 * Refuses while a battle launched from the campaign has a result to come: it
 * would arrive on a campaign that never launched it.
 */
async function refuseOpenBattle(
  store: IMatchStore,
  campaignId: string,
): Promise<void> {
  const stored = readCampaign(campaignId);
  for (const meta of await store.listMatches()) {
    if (meta.coopMission?.campaignId !== campaignId) continue;
    if (meta.status !== 'completed')
      throw new BattleCorrectionError(
        'A battle of this campaign is still being fought. Finish it first.',
      );
    if (
      stored.kind === 'ok' &&
      !isBattleOutcomeApplied(stored.record.body, meta.matchId) &&
      (await readCoopMissionOutcome(store, meta))
    )
      throw new BattleCorrectionError(
        'The result of a finished battle is not on the campaign yet. Try again in a moment.',
      );
  }
}

export async function correctCoopBattle(
  store: IMatchStore,
  entry: ICampaignHostRegistryEntry,
  request: ICorrectBattleRequest,
): Promise<CampaignSaveResult> {
  const { campaignId } = request;
  const result = await entry.host.adoptSavedCheckpoint(
    async () => {
      // Launches and results take the same lock, so none can come between.
      await refuseOpenBattle(store, campaignId);
      // The seat can have gone while the correction waited.
      if (
        getCampaignHostRegistry().liveEntryFor(campaignId) !== entry ||
        !hostMayWrite(entry)
      )
        throw new BattleCorrectionError(
          'The co-op session has changed. Load the page again.',
        );
      return correctCountedBattle(request);
    },
    undefined,
    (saved) => saved.kind === 'ok',
  );
  if (result.kind !== 'ok') return result;
  // One that cannot be counted now keeps waiting, and one that was not fought
  // in a hosted match is counted by the host's page.
  for (const { matchId } of result.record.body.pendingBattleOutcomes ?? []) {
    const meta = await findMatchMeta(store, matchId);
    if (meta) await settleCoopMission(store, meta);
  }
  return result;
}
