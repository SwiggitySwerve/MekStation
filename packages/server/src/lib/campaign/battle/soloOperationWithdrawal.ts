/**
 * Withdraw a cancelled review's staging. The encounter, forces and opposing
 * pilots live in shared vault tables, so another consumer can adopt or edit
 * them while the review waits. A record is removed only while the review's
 * server-only staging evidence proves it is exactly as staged, and nothing
 * that survives references it. Everything else stays, and closing the review
 * detaches it from the campaign. A review without evidence removes nothing.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import type Database from 'better-sqlite3';

import type { SavedSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';

import {
  readSoloScenario,
  unbindSoloScenario,
} from '@/services/campaignPersistence/SoloBattleStore';
import { readSoloStagingProof } from '@/services/campaignPersistence/SoloStagingEvidence';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { encounterIdsReferencingForce } from '@/services/encounter/EncounterRepository.helpers';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { EncounterStatus } from '@/types/encounter';

import {
  pilotsNamedByCampaigns,
  forcesSeatingPilot,
} from './soloWithdrawalReads';

export interface ISoloWithdrawal {
  readonly encounterRemoved: boolean;
  readonly bindingDetached: boolean;
  readonly forcesRemoved: readonly string[];
  readonly pilotsRemoved: readonly string[];
}

/** The staged encounter is still unlaunched and bound to this scenario. */
function abandonedEncounter(
  db: Database.Database,
  campaignId: string,
  stage: SavedSoloOperation,
): boolean {
  const { encounterId, missionId, scenarioId } = stage.selection;
  const repository = getEncounterRepository();
  const encounter = repository.getEncounterById(encounterId);
  const meta = readSoloScenario(db, encounterId);
  return (
    !!encounter &&
    encounter.status !== EncounterStatus.Launched &&
    encounter.status !== EncounterStatus.Completed &&
    !encounter.gameSessionId &&
    !repository.hasSoloBattle(encounterId) &&
    meta?.campaignId === campaignId &&
    meta.contractId === missionId &&
    meta.scenarioId === scenarioId
  );
}

/**
 * Must run inside the cancel transaction, so a refused write leaves every
 * staged record and the review in place. The staging evidence says what
 * the review wrote, even if the live roster has changed.
 */
export function withdrawSoloStaging(
  db: Database.Database,
  campaignId: string,
  stage: SavedSoloOperation,
): ISoloWithdrawal {
  if (!db.inTransaction)
    throw new Error('Withdrawal requires the cancel transaction');
  const encounters = getEncounterRepository();
  const forces = getForceRepository();
  const pilots = getPilotRepository();
  forces.initialize();
  const { encounterId, missionId, scenarioId } = stage.selection;
  // A review saved before staging evidence existed proves nothing.
  const owns =
    readSoloStagingProof(db, campaignId, stage.settings.commandId) ??
    (() => false);
  const abandoned = abandonedEncounter(db, campaignId, stage);
  const encounterRemoved = abandoned && owns('encounter', encounterId);
  const bindingDetached = abandoned && !encounterRemoved;
  // Any encounter that survives this cancel keeps its force links intact.
  const releasable = (forceId: string) =>
    owns('force', forceId) &&
    !forces.getForceById(forceId)?.childIds.length &&
    encounterIdsReferencingForce(forceId).every(
      (id) => encounterRemoved && id === encounterId,
    );
  const forcesRemoved = [stage.playerForceId, stage.opponentForceId].filter(
    releasable,
  );
  const released = new Set(forcesRemoved);
  const unseated = stage.opponentIds.filter(
    (pilotId) =>
      owns('pilot', pilotId) &&
      forcesSeatingPilot(db, pilotId).every((id) => released.has(id)),
  );
  const retained = pilotsNamedByCampaigns(db, unseated);
  const pilotsRemoved = unseated.filter((id) => !retained.has(id));
  if (encounterRemoved && !encounters.deleteEncounter(encounterId).success)
    throw new Error('Cannot cancel this encounter');
  if (bindingDetached)
    unbindSoloScenario(db, encounterId, {
      campaignId,
      contractId: missionId,
      scenarioId,
    });
  for (const forceId of forcesRemoved)
    if (!forces.deleteForce(forceId).success)
      throw new Error('Cannot release staged forces');
  for (const pilotId of pilotsRemoved)
    if (!pilots.delete(pilotId).success)
      throw new Error('Cannot release opposing pilot');
  return { encounterRemoved, bindingDetached, forcesRemoved, pilotsRemoved };
}
