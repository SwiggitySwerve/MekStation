/** A repair or restore must leave every waiting result ready to count. */
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { BattleCorrectionError } from '@/lib/campaign/battle/battleCorrection';
import {
  planCoopBattle,
  planSavedBattle,
} from '@/lib/campaign/coop/coopBattleResult';
import { canLoadCampaignRecord } from '@/lib/campaign/persistence/serializeCampaign';
import { unpackWaitingLogs } from '@/lib/campaign/persistence/waitingLogs';
import { validateAssignmentClaims } from '@/services/campaignPersistence/captureAssignedConstructions';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { GameSide } from '@/types/gameplay';

import { readBattlePilots } from './creditBattlePilots';

/**
 * The planner walks deltas. A missing unit would silently earn nothing.
 * Older reports can omit statistics or whole rows, so require a delta for
 * every unit we know about, without requiring a report row for every delta.
 */
export function completeBattleResult(outcome: IAppliedCombatOutcome): boolean {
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
    if (
      typeof delta?.unitId !== 'string' ||
      !delta.unitId ||
      sides.has(delta.unitId) ||
      !Number.isFinite(delta.pilotState?.wounds) ||
      typeof delta.pilotState.killed !== 'boolean'
    )
      return false;
    sides.set(delta.unitId, delta.side);
  }
  const reported = new Set<string>();
  for (const unit of outcome.report.units) {
    if (
      !sides.has(unit?.unitId) ||
      sides.get(unit.unitId) !== unit.side ||
      reported.has(unit.unitId)
    )
      return false;
    reported.add(unit.unitId);
  }
  return Object.keys(outcome.unitManifest ?? {}).every(
    (id) => sides.get(id) === GameSide.Player,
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
  if (!waiting.every(completeBattleResult))
    throw new BattleCorrectionError('The battle result is incomplete.');
  const checkQueue = (apply: typeof planSavedBattle) => {
    let trial = record;
    for (const outcome of waiting) {
      const { body, plan } = apply(trial, outcome, pilots, record.savedAt);
      if (plan.summary.skippedDuplicate)
        throw new BattleCorrectionError('The waiting battle already counted.');
      trial = { ...trial, body };
      validateSave(trial);
    }
  };
  checkQueue(planSavedBattle);
  // Without an applied manifest, a host can also count the battle by
  // roster id. That path can apply damage the browser would quarantine.
  if (
    record.body.rosterProjection &&
    waiting.some((result) => !result.unitManifest)
  )
    checkQueue(planCoopBattle);
}
