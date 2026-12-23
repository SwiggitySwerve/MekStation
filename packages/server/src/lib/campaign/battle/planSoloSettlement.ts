import type {
  ICampaignBattle,
  ICampaignBattleOutcome,
} from '@/lib/campaign/battle/campaignBattle';
/**
 * Attribute only the player units present at launch. The immutable battle
 * supplies final condition. The campaign supplies prior condition and the
 * active roster. No client outcome, totals or pilot counters are accepted.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { IPilot } from '@/types/pilot';

import {
  labelSoloSalvage,
  soloOpponentDesignations,
} from '@/lib/campaign/battle/soloSalvageDesignation';
import { soloUnitCondition } from '@/lib/campaign/battle/soloUnitCondition';
import {
  assignedIdentity,
  unitMaxStateFromAdapted,
} from '@/lib/campaign/maxState/unitMaxStateResolver';
import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import {
  planBattleOutcome,
  type IBattleOutcomePlan,
} from '@/lib/campaign/processors/planBattleOutcome';
import { processSettlementRepairQueue } from '@/lib/campaign/processors/repairQueueBuilderProcessor';
import { applySalvage } from '@/lib/campaign/processors/salvageProcessor';
import { deriveRosterReadiness } from '@/types/campaign/RosterUnitProjection';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { hashState } from '@/utils/events/hashUtils';

interface ISoloDeployment {
  readonly roster: SerializedCampaignRosterState;
  readonly unitMaxStates: Record<string, IUnitMaxState>;
  readonly openingWounds: ReadonlyMap<string, number>;
}

/** Compare the deployed units with the roster before any settlement effects. */
export function attributeSoloDeployment(
  body: SerializedCampaignBody,
  battle: ICampaignBattle,
  outcome: Pick<ICampaignBattleOutcome, 'campaignId' | 'roster'>,
  designDigests: ReadonlyMap<string, string>,
): ISoloDeployment {
  const roster = body.rosterProjection;
  if (
    !roster ||
    roster.campaignId !== outcome.campaignId ||
    body.id !== outcome.campaignId
  )
    throw new Error('Missing campaign roster');
  const unitMaxStates = { ...body.unitMaxStates };
  const openingWounds = new Map<string, number>();
  const units = new Map(roster.units.map((unit) => [unit.unitId, unit]));
  const pilots = new Map(roster.pilots.map((pilot) => [pilot.pilotId, pilot]));
  if (
    units.size !== roster.units.length ||
    pilots.size !== roster.pilots.length
  )
    throw new Error('Ambiguous campaign roster');
  for (const delta of outcome.roster) {
    const id = delta.rosterUnitId;
    const unit = units.get(id);
    const pilot = delta.pilotRef && pilots.get(delta.pilotRef);
    const condition = battle.session.units.find(
      (u) => u.id === delta.unitId,
    )?.campaignCondition;
    const design = battle.deployment.playerAdapted.find(
      (u) => u.id === delta.unitId,
    );
    const identity = unit && assignedIdentity(unit);
    const digest = designDigests.get(id);
    if (
      !pilot ||
      !unit ||
      !condition ||
      !design ||
      !identity ||
      !digest ||
      !delta.unitRef ||
      !sameNormalizedUnitIdentity(identity.unitRef, delta.unitRef) ||
      unit.pilotId !== pilot.pilotId ||
      pilot.assignedUnitId !== id ||
      pilot.wounds !== condition.pilotWounds ||
      delta.pilotState.wounds < condition.pilotWounds
    )
      throw new Error('Deployed unit or pilot no longer matches the roster');
    const current = body.unitCombatStates[id];
    if (
      current &&
      (current.unitId !== id ||
        current.heatEnd !== condition.heat ||
        hashState([
          current.currentArmorPerLocation,
          current.currentStructurePerLocation,
          current.ammoRemaining,
        ]) !==
          hashState([condition.armor, condition.structure, condition.ammo]))
    )
      throw new Error('Unit condition changed since deployment');
    openingWounds.set(pilot.pilotId, condition.pilotWounds);
    const prior = unitMaxStates[id];
    if (prior?.assignedCopy && prior.assignedCopy.digest !== digest)
      throw new Error('Assigned design changed since deployment');
    unitMaxStates[id] = unitMaxStateFromAdapted(id, design, {
      ...(prior?.designRevision && { designRevision: prior.designRevision }),
      assignedCopy: { ...identity, digest },
    });
  }
  return { roster, unitMaxStates, openingWounds };
}

interface ISoloSettlementPlan {
  readonly receipt: SoloSettlementReceipt;
  readonly body: SerializedCampaignBody;
  readonly updatedRoster: readonly ICampaignRosterEntry[];
  readonly plan: IBattleOutcomePlan;
}

export function planSoloSettlement(
  body: SerializedCampaignBody,
  battle: ICampaignBattle,
  outcome: ICampaignBattleOutcome,
  pilots: readonly IPilot[],
  designDigests: ReadonlyMap<string, string>,
  nowIso: string,
): ISoloSettlementPlan {
  const { combat, encounterId, campaignId } = outcome;
  const { matchId, report } = combat;
  const {
    roster: old,
    unitMaxStates,
    openingWounds,
  } = attributeSoloDeployment(body, battle, outcome, designDigests);
  const campaign = deserializeCampaignBody(body);
  const roster = old.pilots.map(deserializeRosterEntry);
  const plan = planBattleOutcome({
    campaign: {
      ...campaign,
      unitMaxStates,
      battleUnitManifests: {
        ...campaign.battleUnitManifests,
        [matchId]: {
          units: battle.deployment.unitManifest,
          complete: true,
          recordedOn: body.currentDate,
        },
      },
    },
    outcome: combat,
    openingWounds,
    roster,
    pilots,
    nowIso,
    writesVault: true,
  });
  if (
    plan.summary.skippedDuplicate ||
    plan.summary.skippedNonFiniteLocations.length ||
    plan.effects.quarantineRecords.length ||
    plan.battleRecords.size !== outcome.roster.length ||
    plan.summary.unitsUpdated.length !== outcome.roster.length ||
    (combat.contractId && plan.summary.contractUpdated !== combat.contractId)
  )
    throw new Error('Cannot attribute the complete battle outcome');
  const salvaged = applySalvage(combat, plan.campaign);
  const allocation = salvaged.campaign.salvageReports?.[matchId];
  const allocated = salvaged.campaign.salvageAllocations?.[matchId];
  if (!salvaged.summary.allocationCreated || !allocation || !allocated)
    throw new Error('Unable to apply battle salvage');
  const labelled = labelSoloSalvage(
    allocated,
    allocation,
    soloOpponentDesignations(battle.session.units, combat.unitDeltas),
  );
  const unitCombatStates = { ...salvaged.campaign.unitCombatStates };
  for (const id of plan.summary.unitsUpdated) {
    unitCombatStates[id] = soloUnitCondition(
      unitCombatStates[id],
      unitMaxStates[id].maxStructurePerLocation,
    );
  }
  const applied = {
    ...salvaged.campaign,
    salvageAllocations: {
      ...salvaged.campaign.salvageAllocations,
      [matchId]: labelled.allocation,
    },
    salvageReports: {
      ...salvaged.campaign.salvageReports,
      [matchId]: labelled.report,
    },
    unitCombatStates,
  };
  const queued = processSettlementRepairQueue(
    {
      ...applied,
      pendingBattleOutcomes: [],
      recentlyAppliedOutcomes: applied.recentlyAppliedOutcomes?.slice(-1),
    },
    campaign.currentDate,
  ).campaign.repairQueue;
  const next = serializeCampaign({
    ...applied,
    repairQueue: queued,
    updatedAt: nowIso,
  });
  const updatedRoster = roster.map((pilot) => ({
    ...pilot,
    ...plan.pilotPatches.get(pilot.pilotId),
  }));
  const unitIds = plan.summary.unitsUpdated;
  const deployed = new Set(unitIds);
  const result = battleResultForSide(report.winner);
  const missionId = combat.contractId ?? combat.scenarioId ?? matchId;
  const existing = old.missions.find(
    (m) => m.id === missionId && m.result === 'pending',
  );
  const number = existing?.missionNumber ?? old.missionCount + 1;
  const mission = {
    id: existing?.id ?? missionId,
    name: campaign.missions.get(missionId)?.name ?? missionId,
    missionNumber: number,
    result,
    encounterId,
    campaignId,
    gameSessionId: matchId,
    completedAt: nowIso,
    turnsPlayed: report.turnCount,
    deployedUnitIds: unitIds,
  } satisfies SerializedCampaignRosterState['missions'][number];
  const rosterProjection: SerializedCampaignRosterState = {
    ...old,
    missionCount: Math.max(old.missionCount, number),
    activeMissionId:
      old.activeMissionId === missionId ? null : old.activeMissionId,
    missions: existing
      ? old.missions.map((row) => (row === existing ? mission : row))
      : [...old.missions, mission],
    pilots: updatedRoster.map(serializeRosterEntry),
    units: old.units.map((unit) =>
      deployed.has(unit.unitId)
        ? {
            ...unit,
            readiness: deriveRosterReadiness(
              next.unitCombatStates[unit.unitId],
              unitMaxStates[unit.unitId],
            ),
          }
        : unit,
    ),
  };
  const receipt: SoloSettlementReceipt = {
    matchId,
    campaignId,
    result,
    appliedAt: nowIso,
    payment: next.finances.balance - body.finances.balance,
    salvageValue: allocation.totalValueMercenary,
    repairTickets:
      queued?.filter((ticket) => ticket.matchId === matchId).length ?? 0,
    pilotIds: [...plan.summary.pilotsUpdated],
    unitIds: [...unitIds],
  };
  return {
    receipt,
    body: { ...body, ...next, rosterProjection },
    updatedRoster,
    plan,
  };
}
