/**
 * The per-delta step of `applyOutcome` (postBattleProcessor.ts): each unit
 * delta's roster patch, its vault pilot's career record and its campaign unit
 * state. Reads the stores and commits nothing; `applyOutcome` commits the
 * patches and records together at the D-5 commit point (RULES.md).
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IPilotBattleRecord } from '@/types/pilot';

import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { logger } from '@/utils/logger';

import type { IOutcomeUnitWritePlan } from '../battleUnitManifest';
import type { ICampaignWithBattleState } from './postBattleProcessor';

import { buildBattleRecord } from './postBattleProcessor.battleRecords';
import {
  applyPilotDelta,
  applyUnitDelta,
  isLostOnField,
  recordSkippedLocation,
  type ISkippedNonFiniteUnitLocation,
} from './postBattleProcessor.helpers';

export interface IOutcomeDeltaApplicationContext {
  readonly campaign: ICampaignWithBattleState;
  readonly outcome: ICombatOutcome;
  readonly plan: IOutcomeUnitWritePlan;
  readonly wonByPlayer: boolean;
  readonly unitStates: Record<string, IUnitCombatState>;
  readonly nowIso: string;
  /** False on a co-op guest mirror, which must not write host pilots' records. */
  readonly writesVault: boolean;
}

export interface IOutcomeDeltaApplicationResult {
  readonly pilotPatches: Map<string, Partial<ICampaignRosterEntry>>;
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
}: IOutcomeDeltaApplicationContext): IOutcomeDeltaApplicationResult {
  const rosterEntries = useCampaignRosterStore.getState().pilots;
  const vault = usePilotStore.getState().pilots;
  const pilotsByPilotId = buildPilotLookup(vault);
  const entriesByPilotId = new Map(rosterEntries.map((e) => [e.pilotId, e]));
  // D-8 remediation (2026-06-09 audit): kill attribution comes from the
  // after-action report's per-unit rows so campaignKills can increment.
  const reportUnitsById = new Map(
    outcome.report.units.map((u) => [u.unitId, u]),
  );
  const pilotPatches = new Map<string, Partial<ICampaignRosterEntry>>();
  const battleRecords = new Map<string, IPilotBattleRecord>();
  const pilotsUpdated: string[] = [];
  const unitsUpdated: string[] = [];
  const errors: string[] = [...plan.errors];
  const skippedNonFiniteLocations: ISkippedNonFiniteUnitLocation[] = [];
  const rosterUnitIdOf = new Map(
    plan.writes.map((write) => [write.delta, write.rosterUnitId]),
  );

  for (const delta of outcome.unitDeltas) {
    // Design D9 (`add-campaign-fast-forward-api`, `campaign-combat-loop`
    // ADDED requirement "Engine-Derived Outcome Pilot Attribution"):
    // prefer the delta's pilot linkage (the session unit's vault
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
    const pilotResult = applyPilotDelta({
      campaign,
      pilotId: resolvedPilotId,
      delta,
      outcomeWonByPlayer: wonByPlayer,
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
          ),
        );
      }
    }
    // T1: campaign unit state is keyed by the ROSTER unit the write plan
    // (`planOutcomeUnitWrites`) attributes. Opponent, not-on-roster and
    // unattributed units are not written.
    const rosterUnitId = rosterUnitIdOf.get(delta);
    if (rosterUnitId === undefined) continue;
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
    battleRecords,
    pilotsUpdated,
    unitsUpdated,
    errors,
    skippedNonFiniteLocations,
  };
}
