/** A repair or restore must leave every waiting result ready to count. */
import { z } from 'zod';

import type {
  SerializedCampaign,
  SerializedCampaignBody,
} from '@/types/campaign/SerializedCampaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import { battleUnitManifestFor } from '@/lib/campaign/battleUnitManifest';
import {
  planCoopBattle,
  planSavedBattle,
} from '@/lib/campaign/coop/coopBattleResult';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { unpackWaitingLogs } from '@/lib/campaign/persistence/waitingLogs';
import { campaignPilotRecordsSchema } from '@/lib/campaign/personnel/campaignPilotRecords';
import { validateAssignmentClaims } from '@/services/campaignPersistence/captureAssignedConstructions';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { rosterUnitSchema } from '@/types/campaign/campaignSyncSchemas';
import { PilotFinalStatus } from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import { readBattlePilots } from './creditBattlePilots';

// Check only the fields used for attribution and credit. Keep the original
// values for the planner, including a pilot-less encounter's empty reference.
const pilotId = campaignPilotRecordsSchema.shape.pilots.element.shape.pilotId;
const unitId = rosterUnitSchema.shape.unitId.trim().min(1);
const pilotState = z.object({
  wounds: z.int().nonnegative(),
  killed: z.boolean(),
  finalStatus: z.enum(PilotFinalStatus),
  crewSeats: z.array(z.enum(['active', 'unconscious', 'dead'])).optional(),
});
const creditDelta = z.object({
  unitId,
  side: z.enum(GameSide),
  pilotRef: pilotId.or(z.literal('')).nullish(),
  playedBy: z.literal('computer').optional(),
  neverArrived: z.literal(true).optional(),
  isVehicle: z.literal(true).optional(),
  destroyed: z.boolean(),
  pilotState,
  crewState: pilotState.optional(),
  openingCondition: z
    .object({ pilotWounds: z.int().nonnegative().optional() })
    .optional(),
});
const statistics = z.object({
  kills: z.int().nonnegative().optional(),
  damageDealt: z.number().nonnegative().optional(),
  damageReceived: z.number().nonnegative().optional(),
});

// Each manifest entry must name exactly one way to handle the unit.
const manifestEntry = z.union([
  z.strictObject({
    rosterUnitId: unitId,
    crewIds: z.array(pilotId).optional(),
  }),
  z.strictObject({ notOnRoster: z.literal(true) }),
  z.strictObject({ unresolved: z.literal(true), candidates: z.array(unitId) }),
]);

const recordedManifest = z.object({
  complete: z.boolean(),
  units: z.record(z.string(), manifestEntry),
});

export function completeBattleResult(outcome: IAppliedCombatOutcome): boolean {
  return canRecount(outcome, {});
}

/**
 * The planner walks deltas. A missing unit would silently earn nothing.
 * Older reports can omit statistics or whole rows, so require a delta for
 * every unit we know about, without requiring a report row for every delta.
 */
function canRecount(
  outcome: IAppliedCombatOutcome,
  campaign: Pick<SerializedCampaignBody, 'battleUnitManifests'>,
): boolean {
  if (
    typeof outcome?.matchId !== 'string' ||
    !outcome.matchId ||
    outcome.report?.matchId !== outcome.matchId ||
    !Array.isArray(outcome.report.units) ||
    !Array.isArray(outcome.unitDeltas) ||
    outcome.unreadableLog !== undefined
  )
    return false;
  const sides = new Map<string, GameSide>();
  for (const delta of outcome.unitDeltas) {
    if (!creditDelta.safeParse(delta).success || sides.has(delta.unitId))
      return false;
    sides.set(delta.unitId, delta.side);
  }
  const reported = new Set<string>();
  for (const unit of outcome.report.units) {
    if (
      !sides.has(unit?.unitId) ||
      sides.get(unit.unitId) !== unit.side ||
      reported.has(unit.unitId) ||
      !statistics.safeParse(unit).success
    )
      return false;
    reported.add(unit.unitId);
  }
  // A malformed applied manifest must not silently fall back to the launch.
  if (outcome.unitManifest !== undefined && !outcome.unitManifest) return false;
  const manifest = battleUnitManifestFor(campaign, outcome);
  if (manifest === undefined) return true;
  return (
    recordedManifest.safeParse(manifest).success &&
    Object.keys(manifest.units).every((id) => sides.get(id) === GameSide.Player)
  );
}

function validateSave(record: SerializedCampaign): void {
  if (!canLoadCampaignRecord(record, record.campaignId))
    throw new BattleCorrectionError('The campaign cannot be saved.');
  validateAssignmentClaims(record);
  authoritativeStateFromSerializedCampaign(record);
}

/**
 * Exercise the real planner and the next save in order. Nothing is committed:
 * no pilot credit, journal event, campaign save or change to the candidate.
 */
export function validateBattleRecount(record: SerializedCampaign): void {
  validateSave(record);
  const waiting: readonly IAppliedCombatOutcome[] =
    unpackWaitingLogs(record.body.pendingBattleOutcomes) ?? [];
  if (!waiting.length) return;
  const pilots = readBattlePilots(getPilotRepository(), record.body);
  if (!waiting.every((outcome) => canRecount(outcome, record.body)))
    throw new BattleCorrectionError('The battle result is incomplete.');
  const roster = record.body.rosterProjection;
  const checkQueue = (
    apply: typeof planSavedBattle,
    rosterIds?: ReadonlySet<string>,
  ) => {
    let trial = record;
    for (const outcome of waiting) {
      const { body, plan } = apply(trial, outcome, pilots, record.savedAt);
      if (plan.summary.skippedDuplicate)
        throw new BattleCorrectionError('The waiting battle already counted.');
      // The planner omits computer allies and quarantined units from writes.
      if (
        rosterIds &&
        plan.summary.unitsUpdated.some((id) => !rosterIds.has(id))
      )
        throw new BattleCorrectionError(
          'The battle names a unit missing from the roster.',
        );
      trial = { ...trial, body };
      validateSave(trial);
    }
  };
  // Only the recorded mapping can be checked against the saved roster.
  // A browser launch can use session ids unrelated to the roster ids.
  checkQueue(
    planSavedBattle,
    roster && new Set(roster.units.map((unit) => unit.unitId)),
  );
  // Without an applied manifest, a host can also count the battle by
  // roster id. That path can apply damage the browser would quarantine.
  if (roster && waiting.some((result) => !result.unitManifest))
    checkQueue(planCoopBattle);
}
