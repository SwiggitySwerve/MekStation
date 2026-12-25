import type { ICampaign, IMission } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';
import type { IDailyBattleAuditEntry } from '@/types/campaign/IDailyBattleAuditEntry';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { emitPendingOutcomeAdded } from '@/lib/campaign/campaignOutcomeEvents';
import { reconcileMissionCopy } from '@/lib/campaign/missionStatusMachine';
import {
  rehydrateCampaignMission,
  rehydrateMissionMap,
} from '@/lib/campaign/persistence/missionSerialization';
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
function mergeSerializedMap<K, V>(
  serializedEntries: ReadonlyArray<readonly [K, V]> | undefined,
  liveEntries: Map<K, V>,
): Map<K, V> {
  const merged = new Map<K, V>(serializedEntries ?? []);
  liveEntries.forEach((value, key) => {
    merged.set(key, value);
  });
  return merged;
}
function mergeSerializedMissionMap(
  serializedEntries: ReadonlyArray<readonly [string, IMission]> | undefined,
  liveEntries: Map<string, IMission>,
): Map<string, IMission> {
  const merged = rehydrateMissionMap(serializedEntries);
  liveEntries.forEach((value, key) => {
    // The live (missions-store) copy wins unless the saved campaign has the
    // mission further along; it must never reopen a settled contract.
    merged.set(
      key,
      reconcileMissionCopy(rehydrateCampaignMission(value), merged.get(key)),
    );
  });
  return merged;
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
  forces: Map<string, IForce>,
  missions: Map<string, IMission>,
): ICampaign {
  const { reviewedBattleIds, ...battleState } = mergeBattleOutcomeState(
    null,
    serialized,
  );
  // The live maps go in first: which market offers stay depends on the
  // missions the campaign really has.
  const campaign = deserializeCampaignBody({
    ...serialized,
    forces: [...mergeSerializedMap(serialized.forces, forces)],
    missions: [...mergeSerializedMissionMap(serialized.missions, missions)],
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
