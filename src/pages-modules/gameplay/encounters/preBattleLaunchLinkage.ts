/** @spec openspec/specs/encounter-system/spec.md */
import type { IEncounter } from '@/types/encounter/EncounterInterfaces';
import type { IForce } from '@/types/force';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import { isReplayBvTotal } from '@/replay-library/eventMetadata';
import { calculateForceTotals } from '@/types/quickgame/QuickGameInterfaces';

export interface IPreBattleLaunchLinkageInput {
  readonly encounter: IEncounter;
  readonly campaignId?: string | readonly string[] | null;
  readonly missionId?: string | readonly string[] | null;
}

function queryValue(
  value: string | readonly string[] | null | undefined,
): string | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function forceSummary(force: IEncounter['playerForce']): string {
  if (!force) {
    return '(missing force)';
  }
  return `${force.forceName} (${force.totalBV} BV, ${force.unitCount} units)`;
}

function opponentSummary(encounter: IEncounter): string {
  if (encounter.opponentForce !== undefined) {
    return forceSummary(encounter.opponentForce);
  }
  if (encounter.opForConfig) {
    return 'Generated OpFor';
  }
  return '(no opponent)';
}

export function buildPreBattleLaunchLinkage({
  encounter,
  campaignId,
  missionId,
}: IPreBattleLaunchLinkageInput): IBattleLaunchLinkage & {
  readonly missionId?: string | null;
} {
  const routeCampaignId = queryValue(campaignId);
  const routeMissionId = queryValue(missionId);
  const meta = encounter.campaignMeta;

  const resolvedCampaignId = meta?.campaignId ?? routeCampaignId;
  const resolvedContractId =
    meta?.contractId ?? (routeCampaignId ? routeMissionId : null);
  const resolvedScenarioId =
    meta?.scenarioId ??
    (resolvedCampaignId && routeMissionId ? encounter.id : null);

  const player = encounter.playerForce;
  const opponent = encounter.opponentForce;
  const bvTotal =
    player &&
    opponent &&
    isReplayBvTotal(player.totalBV) &&
    isReplayBvTotal(opponent.totalBV)
      ? calculateForceTotals([
          { bv: player.totalBV, tonnage: 0 },
          { bv: opponent.totalBV, tonnage: 0 },
        ]).totalBV
      : undefined;

  return {
    ...(bvTotal !== undefined ? { quickMeta: { bvTotal } } : {}),
    encounterId: encounter.id,
    campaignId: resolvedCampaignId ?? null,
    contractId: resolvedContractId ?? null,
    scenarioId: resolvedScenarioId ?? null,
    missionId: routeMissionId ?? meta?.contractId ?? null,
    encounterMeta: {
      encounterId: encounter.id,
      encounterName: encounter.name,
      templateType: encounter.template ?? null,
      playerForceSummary: forceSummary(encounter.playerForce),
      opponentSummary: opponentSummary(encounter),
    },
  };
}

export interface IResolvedLaunchCampaign {
  readonly campaignId: string | null;
  readonly conflict: boolean;
}

/**
 * Resolve the effective campaign id for roster-linked slots, matching
 * `resolvePreBattleCampaignContext` (`forceSummaryBuilder.ts`) and
 * `resolveAssignedCampaignUnit` (`assignedUnitLookup.ts`). Falls back to a
 * single consistent slot-level `assignment.campaignId` when `linkage.campaignId`
 * is absent, and flags conflicts so launch fails closed instead of borrowing
 * another campaign's roster or falling back to latest library saves.
 */
export function resolveLaunchCampaign(
  linkageCampaignId: string | null | undefined,
  force?: IForce,
  opponent?: IForce,
): IResolvedLaunchCampaign {
  const fromLinkage = queryValue(linkageCampaignId);
  const rosterSlots = [
    ...(force?.assignments ?? []),
    ...(opponent?.assignments ?? []),
  ].filter((slot) => slot.unitId && slot.rosterUnitId);
  if (rosterSlots.length === 0) {
    return { campaignId: fromLinkage, conflict: false };
  }

  const slotCampaignIds = new Set<string>();
  for (const slot of rosterSlots) {
    const slotCampaignId = queryValue(slot.campaignId);
    if (slotCampaignId !== null) {
      slotCampaignIds.add(slotCampaignId);
    }
  }

  if (fromLinkage !== null) {
    const conflict = Array.from(slotCampaignIds).some(
      (slotCampaignId) => slotCampaignId !== fromLinkage,
    );
    return conflict
      ? { campaignId: null, conflict: true }
      : { campaignId: fromLinkage, conflict: false };
  }

  if (slotCampaignIds.size > 1) {
    return { campaignId: null, conflict: true };
  }
  if (slotCampaignIds.size === 1) {
    return { campaignId: Array.from(slotCampaignIds)[0], conflict: false };
  }
  return { campaignId: null, conflict: false };
}
