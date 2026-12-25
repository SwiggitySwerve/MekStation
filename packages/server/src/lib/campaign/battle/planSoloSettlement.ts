import type {
  ICampaignBattle,
  ICampaignBattleOutcome,
} from '@/lib/campaign/battle/campaignBattle';
import type { SalvageNewPrices } from '@/lib/campaign/salvage/salvageEngine';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
/**
 * Attribute only the player units present at launch. The immutable battle
 * supplies final condition. The campaign supplies prior condition and the
 * active roster. No client outcome, totals or pilot counters are accepted.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  SerializedCampaignBody,
  SerializedCampaignRosterState,
} from '@/types/campaign/SerializedCampaign';
import type { SoloSettlementReceipt } from '@/types/campaign/SoloSettlement';
import type {
  IUnitMaxState,
  IUnitNewPrice,
} from '@/types/campaign/UnitCombatState';
import type { IPilot } from '@/types/pilot';

import { recordedCondition } from '@/lib/campaign/battle/battleCondition';
import { settledRoster } from '@/lib/campaign/battle/settledRoster';
import {
  labelSoloSalvage,
  soloOpponentDesignations,
} from '@/lib/campaign/battle/soloSalvageDesignation';
import { withSparesAsSaved } from '@/lib/campaign/maxState/knownSpares';
import {
  assignedIdentity,
  unitMaxStateFromAdapted,
} from '@/lib/campaign/maxState/unitMaxStateResolver';
import { deserializeRosterEntry } from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { rememberMechCrew } from '@/lib/campaign/personnel/knownMechCrews';
import { fightingCrew } from '@/lib/campaign/personnel/vehicleCrew';
import {
  planBattleOutcome,
  type IBattleOutcomePlan,
} from '@/lib/campaign/processors/planBattleOutcome';
import { processSettlementRepairQueue } from '@/lib/campaign/processors/repairQueueBuilderProcessor';
import { applySalvage } from '@/lib/campaign/processors/salvageProcessor';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { hashState } from '@/utils/events/hashUtils';

interface ISoloDeployment {
  readonly roster: SerializedCampaignRosterState;
  readonly unitMaxStates: Record<string, IUnitMaxState>;
}

/**
 * The crew who fought beside the deployed drivers. The roster cannot
 * change while an operation is open, so this is who deployed.
 */
export function soloCrewAboard(
  body: SerializedCampaignBody,
  deltas: ICampaignBattleOutcome['roster'],
): ICampaignRosterEntry[] {
  const roster = body.rosterProjection;
  const people = (roster?.pilots ?? []).map(deserializeRosterEntry);
  return deltas.flatMap(({ rosterUnitId }) =>
    fightingCrew(
      roster?.units.find((unit) => unit.unitId === rosterUnitId),
      people,
    ),
  );
}

/** Compare the deployed units with the roster before any settlement effects. */
export function attributeSoloDeployment(
  body: SerializedCampaignBody,
  battle: ICampaignBattle,
  outcome: Pick<ICampaignBattleOutcome, 'campaignId' | 'roster'>,
  designDigests: ReadonlyMap<string, string>,
  newPrices?: ReadonlyMap<string, IUnitNewPrice>,
): ISoloDeployment {
  const roster = body.rosterProjection;
  if (
    !roster ||
    roster.campaignId !== outcome.campaignId ||
    body.id !== outcome.campaignId
  )
    throw new Error('Missing campaign roster');
  const unitMaxStates = { ...body.unitMaxStates };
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
    const fought = battle.session.units.find((u) => u.id === delta.unitId);
    const condition = fought?.campaignCondition;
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
    if (unit.crewIds?.some((one) => pilots.get(one)?.assignedUnitId !== id))
      throw new Error('The crew no longer matches the roster');
    const current = body.unitCombatStates[id];
    // What the stores held is no part of the unit's own condition.
    const { bombs: _stores, ...opening } = condition;
    if (
      current &&
      (current.unitId !== id ||
        hashState(opening) !==
          hashState(
            recordedCondition(design, {
              state: current,
              pilotWounds: pilot.wounds,
              heat: current.heatEnd,
            }),
          ))
    )
      throw new Error('Unit condition changed since deployment');
    const prior = unitMaxStates[id];
    if (prior?.assignedCopy && prior.assignedCopy.digest !== digest)
      throw new Error('Assigned design changed since deployment');
    const newPrice = newPrices?.get(id) ?? prior?.newPrice;
    const next = unitMaxStateFromAdapted(id, design, {
      ...(newPrice && { newPrice }),
      ...(prior?.crewRole && { crewRole: prior.crewRole }),
      ...(prior?.crewSize && { crewSize: prior.crewSize }),
      ...(prior?.mechCrew !== undefined && { mechCrew: prior.mechCrew }),
      ...(prior?.fieldKitchens !== undefined && {
        fieldKitchens: prior.fieldKitchens,
      }),
      ...(prior?.mashTheatres !== undefined && {
        mashTheatres: prior.mashTheatres,
      }),
      ...(prior?.designRevision && { designRevision: prior.designRevision }),
      assignedCopy: { ...identity, digest },
    });
    unitMaxStates[id] = prior ? withSparesAsSaved(prior, next) : next;
    // Not written: the settlement below reads who sat where.
    rememberMechCrew(unitMaxStates[id], fought.crewType);
  }
  return { roster, unitMaxStates };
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
  newPrices?: ReadonlyMap<string, IUnitNewPrice>,
  salvagePrices?: SalvageNewPrices,
  /** The names of the opponents' catalog designs, by reference. */
  opponentNames: Readonly<Record<string, string>> = {},
): ISoloSettlementPlan {
  const { combat, encounterId, campaignId } = outcome;
  const { matchId, report } = combat;
  const { roster: old, unitMaxStates } = attributeSoloDeployment(
    body,
    battle,
    outcome,
    designDigests,
    newPrices,
  );
  const campaign: ICampaignWithCommand = deserializeCampaignBody(body);
  const roster = old.pilots.map(deserializeRosterEntry);
  const crew = soloCrewAboard(body, outcome.roster);
  const plan = planBattleOutcome({
    campaign: {
      ...campaign,
      // The desk offers a follow-up for one round only.
      ...(campaign.contractMarket && {
        contractMarket: {
          ...campaign.contractMarket,
          offers: campaign.contractMarket.offers.filter(
            ({ followUpOf }) => followUpOf === undefined,
          ),
        },
      }),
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
    roster,
    units: old.units,
    pilots,
    nowIso,
    writesVault: true,
  });
  if (
    plan.summary.skippedDuplicate ||
    plan.summary.skippedNonFiniteLocations.length ||
    plan.effects.quarantineRecords.length ||
    plan.battleRecords.size !== outcome.roster.length + crew.length ||
    crew.some(({ pilotId }) => !plan.battleRecords.has(pilotId)) ||
    plan.summary.unitsUpdated.length !== outcome.roster.length ||
    (combat.contractId && plan.summary.contractUpdated !== combat.contractId)
  )
    throw new Error('Cannot attribute the complete battle outcome');
  const salvaged = applySalvage(
    combat,
    plan.campaign,
    undefined,
    salvagePrices,
  );
  const allocation = salvaged.campaign.salvageReports?.[matchId];
  const allocated = salvaged.campaign.salvageAllocations?.[matchId];
  if (!salvaged.summary.allocationCreated || !allocation || !allocated)
    throw new Error('Unable to apply battle salvage');
  const labelled = labelSoloSalvage(
    allocated,
    allocation,
    soloOpponentDesignations(
      battle.session.units,
      combat.unitDeltas,
      opponentNames,
    ),
  );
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
    ...settledRoster(old, updatedRoster, unitIds, {
      unitCombatStates: next.unitCombatStates,
      unitMaxStates,
    }),
    missionCount: Math.max(old.missionCount, number),
    activeMissionId:
      old.activeMissionId === missionId ? null : old.activeMissionId,
    missions: existing
      ? old.missions.map((row) => (row === existing ? mission : row))
      : [...old.missions, mission],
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
    pilotIds: plan.summary.pilotsUpdated.filter(
      (id) => !crew.some(({ pilotId }) => pilotId === id),
    ),
    ...(crew.length > 0 && { crewIds: crew.map(({ pilotId }) => pilotId) }),
    unitIds: [...unitIds],
  };
  return {
    receipt,
    body: { ...body, ...next, rosterProjection },
    updatedRoster,
    plan,
  };
}
