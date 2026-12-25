/**
 * The per-delta step of `planBattleOutcome`: each unit delta's roster patch,
 * its vault pilot's career record and its campaign unit state. Reads only the
 * roster and vault it is given and commits nothing; the browser wrapper
 * (postBattleProcessor.ts) commits the patches and records together at the
 * D-5 commit point (RULES.md).
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';
import type { IPilot } from '@/types/pilot/PilotInterfaces';
import type { IUnitReport } from '@/utils/gameplay/postBattleReport';

import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import { mechCrewOf } from '@/lib/campaign/personnel/knownMechCrews';
import {
  fightingCrew,
  rollWreckHits,
  seatState,
} from '@/lib/campaign/personnel/vehicleCrew';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { battleResultForSide } from '@/types/gameplay/BattleResult';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { logger } from '@/utils/logger';

import type { IOutcomeUnitWritePlan } from '../battleUnitManifest';
import type { ICampaignWithBattleState } from './planBattleOutcome';

import { refitsToCarryHitsThrough } from '../refit/refitDamagedParts';
import {
  applyPilotDelta,
  applyUnitDelta,
  isLostOnField,
  recordSkippedLocation,
  type ISkippedNonFiniteUnitLocation,
} from './postBattleProcessor.helpers';

/** What one applied campaign battle did for one vault pilot. */
function buildBattleRecord(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  report: IUnitReport | undefined,
  /** How this person came out; a crew member's is not the driver's. */
  pilotState: IUnitCombatDelta['pilotState'] = delta.pilotState,
): IPilotBattleRecord {
  const survived =
    !pilotState.killed && pilotState.finalStatus !== PilotFinalStatus.KIA;
  const ejected = readDeltaExitReason(outcome, delta) === 'ejected';
  const result = battleResultForSide(outcome.report.winner);
  const team = outcome.unitDeltas.filter((d) => d.side === GameSide.Player);
  const enemies = outcome.unitDeltas.length - team.length;
  const soleSurvivor =
    team.length > 1 &&
    survived &&
    !ejected &&
    !delta.destroyed &&
    team.every(
      (d) =>
        d === delta ||
        d.destroyed ||
        readDeltaExitReason(outcome, d) === 'ejected',
    );
  return {
    matchId: outcome.matchId,
    campaignId: campaign.id,
    contractId: outcome.contractId,
    scenarioId: outcome.scenarioId,
    appliedOn: campaign.currentDate.toISOString(),
    kills: Math.max(0, report?.kills ?? 0),
    damageDealt: report?.damageDealt ?? 0,
    damageReceived: report?.damageReceived ?? 0,
    survived,
    result,
    ...(ejected && { ejected: true }),
    ...(result === 'victory' &&
      enemies >= 2 * team.length && { wonOutnumbered: true }),
    ...(result === 'victory' && soleSurvivor && { soleSurvivorWin: true }),
  };
}

/**
 * How a member of a vehicle's crew other than its driver came out. The battle
 * tracks the driver only; the others are hurt when the vehicle is destroyed
 * or its crew killed (`ResolveScenarioTracker.java:995-1062`). The roll is
 * the match's and the person's own, so it repeats.
 */
function crewState(
  campaign: ICampaign,
  matchId: string,
  pilotId: string,
  delta: IUnitCombatDelta,
): IUnitCombatDelta['pilotState'] {
  const hits =
    delta.destroyed || (delta.crewState ?? delta.pilotState).killed
      ? rollWreckHits(
          createKeyedRandom(campaign, `wreck-crew:${matchId}:${pilotId}`),
          // Alternate counts as advanced here (`CampaignOptions.java:316`).
          campaign.options.medicalSystem === MedicalSystem.ADVANCED ||
            campaign.options.medicalSystem === MedicalSystem.ALTERNATE,
        )
      : 0;
  const killed = hits >= 6;
  return {
    conscious: !killed,
    wounds: hits,
    killed,
    finalStatus: killed
      ? PilotFinalStatus.KIA
      : hits > 0
        ? PilotFinalStatus.Wounded
        : PilotFinalStatus.Active,
  };
}

export interface IOutcomeDeltaApplicationContext {
  readonly campaign: ICampaignWithBattleState;
  readonly outcome: ICombatOutcome;
  readonly plan: IOutcomeUnitWritePlan;
  readonly wonByPlayer: boolean;
  readonly unitStates: Record<string, IUnitCombatState>;
  readonly nowIso: string;
  /** False on a co-op guest mirror, which must not write host pilots' records. */
  readonly writesVault: boolean;
  /** The campaign roster the pilot patches are computed from. */
  readonly roster: readonly ICampaignRosterEntry[];
  /** Who else is aboard a unit, when its launch did not record them. */
  readonly units?: readonly IRosterUnitProjection[];
  /** The vault pilots the career records are written for. */
  readonly pilots: readonly IPilot[];
}

export interface IOutcomeDeltaApplicationResult {
  readonly pilotPatches: Map<string, Partial<ICampaignRosterEntry>>;
  /** The unit deltas again for the crew besides the driver, a person each. */
  readonly crewDeltas: readonly IUnitCombatDelta[];
  readonly battleRecords: Map<string, IPilotBattleRecord>;
  readonly pilotsUpdated: string[];
  readonly unitsUpdated: string[];
  readonly errors: string[];
  readonly skippedNonFiniteLocations: ISkippedNonFiniteUnitLocation[];
}

export function applyOutcomeDeltas({
  campaign,
  outcome,
  plan,
  wonByPlayer,
  unitStates,
  nowIso,
  writesVault,
  roster,
  units = [],
  pilots,
}: IOutcomeDeltaApplicationContext): IOutcomeDeltaApplicationResult {
  const pilotsByPilotId = buildPilotLookup(pilots);
  const entriesByPilotId = new Map(roster.map((e) => [e.pilotId, e]));
  // D-8 remediation (2026-06-09 audit): kill attribution comes from the
  // after-action report's per-unit rows so campaignKills can increment.
  const reportUnitsById = new Map(
    outcome.report.units.map((u) => [u.unitId, u]),
  );
  const pilotPatches = new Map<string, Partial<ICampaignRosterEntry>>();
  const crewDeltas: IUnitCombatDelta[] = [];
  const battleRecords = new Map<string, IPilotBattleRecord>();
  const pilotsUpdated: string[] = [];
  const unitsUpdated: string[] = [];
  const errors: string[] = [...plan.errors];
  const skippedNonFiniteLocations: ISkippedNonFiniteUnitLocation[] = [];
  const rosterUnitIdOf = new Map(
    plan.writes.map((write) => [write.delta, write.rosterUnitId]),
  );

  // Whoever the battle tracked is credited through their own delta only.
  const trackedIds = new Set(
    outcome.unitDeltas.map((delta) => delta.pilotRef ?? delta.unitId),
  );

  for (const delta of outcome.unitDeltas) {
    // Opposing units stay in the report and the salvage. Their pilots are not
    // on the roster, and one who is must not be credited for the other side.
    if (delta.side !== GameSide.Player) continue;
    // `campaign-combat-loop` requirement "Engine-Derived Outcome Pilot
    // Attribution": prefer the delta's pilot linkage (the session unit's vault
    // `pilotRef`) over the session-scoped `unitId` when resolving roster
    // entries and vault pilots — `unitId` is a composite
    // (`${side}-${slot}-${unitRef}`) and was never actually a pilot id;
    // it only "worked" when a fixture rigged `unitId === pilotId`.
    // Falling back to `unitId` when `pilotRef` is absent (persisted
    // outcomes, hand-built fixtures predating this field) keeps every
    // existing linkage-free outcome resolving byte-for-byte as before.
    // Kill attribution (`reportUnitsById`) stays keyed on `unitId` —
    // after-action report rows are session-scoped and already
    // consistent on that key.
    const resolvedPilotId = delta.pilotRef ?? delta.unitId;
    const entry = entriesByPilotId.get(resolvedPilotId) ?? null;
    const pilot = pilotsByPilotId.get(resolvedPilotId) ?? null;
    // Wounds the pilot brought into the battle are already on the roster.
    const initial = delta.openingCondition?.pilotWounds;
    // Only the pilot-credit calculation consumes an increment. The report,
    // career record, and applied outcome retain the actual final condition.
    const newHits = (
      state: IUnitCombatDelta['pilotState'],
    ): IUnitCombatDelta['pilotState'] =>
      initial === undefined
        ? state
        : {
            ...state,
            wounds: state.wounds - initial,
            finalStatus:
              state.wounds === initial &&
              state.finalStatus === PilotFinalStatus.Wounded
                ? PilotFinalStatus.Active
                : state.finalStatus,
          };
    const pilotResult = applyPilotDelta({
      campaign,
      matchId: outcome.matchId,
      pilotId: resolvedPilotId,
      delta: { ...delta, pilotState: seatState(newHits(delta.pilotState), 0) },
      entry,
      pilot,
      killCount: reportUnitsById.get(delta.unitId)?.kills ?? 0,
    });
    if (pilotResult) {
      pilotPatches.set(resolvedPilotId, pilotResult.patch);
      pilotsUpdated.push(resolvedPilotId);
      // The career record goes with the roster patch that moves this pilot's
      // per-campaign counters: one owner of outcome application (RULES.md).
      if (pilot && writesVault) {
        battleRecords.set(
          resolvedPilotId,
          buildBattleRecord(
            campaign,
            outcome,
            delta,
            reportUnitsById.get(delta.unitId),
            seatState(delta.pilotState, 0),
          ),
        );
      }
    }
    // T1: campaign unit state is keyed by the ROSTER unit the write plan
    // (`planOutcomeUnitWrites`) attributes. Not-on-roster and unattributed
    // units are not written.
    const rosterUnitId = rosterUnitIdOf.get(delta);
    if (rosterUnitId === undefined) continue;
    // The named crew share the mission, its experience and its kills:
    // MekHQ credits each kill to everyone aboard (`assignKills`,
    // `ResolveScenarioTracker.java:829-872`).
    // Whoever was aboard at launch, wherever they sit now. A battle without
    // that record counts who is aboard today.
    const launched = plan.appliedManifest[delta.unitId];
    const aboard =
      launched && 'rosterUnitId' in launched && launched.crewIds
        ? launched.crewIds
        : fightingCrew(
            units.find((unit) => unit.unitId === rosterUnitId),
            roster,
          ).map(({ pilotId }) => pilotId);
    const limits = campaign.unitMaxStates?.[rosterUnitId];
    const isMech =
      limits?.crewRole === CampaignPersonnelRole.PILOT ||
      mechCrewOf(limits) !== undefined;
    for (const [place, memberId] of aboard.entries()) {
      const member = entriesByPilotId.get(memberId);
      if (!member || trackedIds.has(memberId)) continue;
      const state = isMech
        ? seatState(newHits(delta.crewState ?? delta.pilotState), place + 1)
        : crewState(campaign, outcome.matchId, memberId, delta);
      crewDeltas.push({ ...delta, pilotRef: memberId, pilotState: state });
      const record = pilotsByPilotId.get(memberId) ?? null;
      const result = applyPilotDelta({
        campaign,
        matchId: outcome.matchId,
        pilotId: memberId,
        delta: { ...delta, pilotState: state },
        entry: member,
        pilot: record,
        killCount: reportUnitsById.get(delta.unitId)?.kills ?? 0,
      });
      if (!result) continue;
      pilotPatches.set(memberId, result.patch);
      pilotsUpdated.push(memberId);
      if (record && writesVault) {
        battleRecords.set(
          memberId,
          buildBattleRecord(
            campaign,
            outcome,
            delta,
            reportUnitsById.get(delta.unitId),
            state,
          ),
        );
      }
    }
    try {
      const next = applyUnitDelta(
        unitStates[rosterUnitId],
        { ...delta, unitId: rosterUnitId },
        outcome.matchId,
        nowIso,
        isLostOnField(outcome, delta, wonByPlayer),
        recordSkippedLocation(
          skippedNonFiniteLocations,
          rosterUnitId,
          outcome.matchId,
        ),
        campaign.unitMaxStates?.[rosterUnitId],
        refitsToCarryHitsThrough(
          campaign.refitOrders ?? [],
          rosterUnitId,
          campaign.battleUnitManifests?.[outcome.matchId]?.recordedOn,
        ),
      );
      unitStates[rosterUnitId] = next;
      unitsUpdated.push(rosterUnitId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`unit ${delta.unitId}: ${message}`);
      logger.error(
        `[postBattleProcessor] Failed to apply unit delta for ${delta.unitId}:`,
        err,
      );
    }
  }

  return {
    pilotPatches,
    crewDeltas,
    battleRecords,
    pilotsUpdated,
    unitsUpdated,
    errors,
    skippedNonFiniteLocations,
  };
}
