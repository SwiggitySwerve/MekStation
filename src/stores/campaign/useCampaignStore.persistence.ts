import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { emitPendingOutcomeAdded } from '@/lib/campaign/campaignOutcomeEvents';
import {
  deserializeCampaignBody,
  serializeCampaign as serializeCampaignBody,
} from '@/lib/campaign/persistence/serializeCampaign';
import { lifecycleAwareStorage } from '@/stores/utils/lifecycleAwareStorage';

import { mergeBattleOutcomeState } from './campaignBattleOutcomeState';
import { useCampaignRosterStore } from './useCampaignRosterStore';

/**
 * The campaign as the store keeps it in the browser: the saved body without
 * what the server owns or another store holds, with the battle records always
 * present. Saves from before unit damage was kept lack `unitCombatStates`.
 */
export interface SerializedCampaignState extends Omit<
  SerializedCampaignBody,
  'houseRules' | 'rosterProjection' | 'unitCombatStates'
> {
  readonly campaignStartDate: string;
  readonly pendingBattleOutcomes: readonly ICombatOutcome[];
  readonly processedBattleIds: readonly string[];
  readonly reviewedBattleIds: Readonly<Record<string, number>>;
  readonly dailyBattleAudit: readonly IDailyBattleAuditEntry[];
  readonly unitCombatStates?: SerializedCampaignBody['unitCombatStates'];
}
export function withBattleQueueAttached(
  campaign: ICampaign,
  pending: readonly ICombatOutcome[],
  processed: readonly string[],
): ICampaign {
  return {
    ...campaign,
    ...mergeBattleOutcomeState(campaign, {
      pendingBattleOutcomes: pending,
      processedBattleIds: processed,
    }),
  } as ICampaign & {
    readonly pendingBattleOutcomes: readonly ICombatOutcome[];
    readonly processedBattleIds: readonly string[];
  };
}
export function snapshotRosterPilots(): readonly ICampaignRosterEntry[] {
  return [...useCampaignRosterStore.getState().pilots];
}
export function serializeCampaign(
  campaign: ICampaign,
  pendingBattleOutcomes: readonly ICombatOutcome[] = [],
  processedBattleIds: readonly string[] = [],
  reviewedBattleIds: Record<string, number> = {},
): SerializedCampaignState {
  const battleState = mergeBattleOutcomeState(campaign, {
    pendingBattleOutcomes,
    processedBattleIds,
    reviewedBattleIds,
  });
  const body = serializeCampaignBody(campaign);
  return {
    ...body,
    campaignStartDate: body.campaignStartDate ?? body.currentDate,
    ...battleState,
    dailyBattleAudit: body.dailyBattleAudit ?? [],
  };
}
export function deserializeCampaign(
  serialized: SerializedCampaignState,
): ICampaign {
  const { reviewedBattleIds, ...battleState } = mergeBattleOutcomeState(
    null,
    serialized,
  );
  const campaign = deserializeCampaignBody({
    ...serialized,
    ...battleState,
    unitCombatStates: serialized.unitCombatStates ?? {},
  });
  return { ...campaign, reviewedBattleIds } as ICampaign;
}
export function persistCampaignRecord(
  campaign: ICampaign,
  pendingBattleOutcomes: readonly ICombatOutcome[],
  processedBattleIds: readonly string[],
  reviewedBattleIds: Record<string, number>,
): void {
  const serialized = serializeCampaign(
    campaign,
    pendingBattleOutcomes,
    processedBattleIds,
    reviewedBattleIds,
  );
  lifecycleAwareStorage.setItem(
    `campaign-${campaign.id}`,
    JSON.stringify({ state: serialized }),
  );
}
export function emitPendingOutcomeAddedEvent(
  campaign: ICampaign | null,
  outcome: ICombatOutcome,
  queueLength: number,
): void {
  if (!campaign) return;
  try {
    emitPendingOutcomeAdded({
      campaignId: campaign.id,
      matchId: outcome.matchId,
      contractId: outcome.contractId,
      scenarioId: outcome.scenarioId,
      queueLength,
    });
  } catch {
    return;
  }
}
