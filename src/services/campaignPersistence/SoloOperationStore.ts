/**
 * A campaign has at most one deployment under review, in play, or awaiting
 * settlement. Its opaque command id also identifies the launch retry.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { z } from 'zod';

import { soloRequestIdSchema } from '@/types/campaign/SoloCampaign';
import { soloEncounterSelectionSchema } from '@/types/campaign/SoloEncounter';
import { soloOperationSchema } from '@/types/campaign/SoloOperations';
export { settledSoloOperations } from './SoloSettlementStore';
import { captureSoloStagingEvidence } from './SoloStagingEvidence';

const savedOperationSchema = z.strictObject({
  settings: soloOperationSchema,
  selection: soloEncounterSelectionSchema,
  playerForceId: soloRequestIdSchema,
  opponentForceId: soloRequestIdSchema,
  opponentIds: z.array(soloRequestIdSchema),
  opponents: z.array(z.string().min(1)),
  rosterDigest: z.string().length(64),
  scenarioDigest: z.string().length(64),
});
export type SavedSoloOperation = z.infer<typeof savedOperationSchema>;
export function installSoloOperations(db: Database.Database): void {
  if (!db.inTransaction)
    throw new Error('Operation storage requires the creation transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS solo_operation_reviews(
 campaign_id TEXT NOT NULL REFERENCES solo_campaign_workspaces(campaign_id),
 command_id TEXT NOT NULL,
 operation TEXT NOT NULL,
 closed INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY (campaign_id,command_id)
 );
 CREATE UNIQUE INDEX IF NOT EXISTS open_solo_operation ON solo_operation_reviews(campaign_id) WHERE closed=0;`);
}
export function readSoloOperation(
  db: Database.Database,
  campaignId: string,
): SavedSoloOperation | undefined {
  const json = db
    .prepare(
      'SELECT operation FROM solo_operation_reviews WHERE campaign_id=? AND closed=0',
    )
    .pluck()
    .get(campaignId);
  if (json === undefined) return;
  if (typeof json !== 'string') throw new Error('Missing operation data');
  return savedOperationSchema.parse(JSON.parse(json));
}
export function saveSoloOperation(
  db: Database.Database,
  campaignId: string,
  operation: SavedSoloOperation,
): void {
  if (!db.inTransaction)
    throw new Error('Review requires a campaign transaction');
  const saved = savedOperationSchema.parse(operation);
  db.prepare(
    'INSERT INTO solo_operation_reviews(campaign_id,command_id,operation) VALUES(?,?,?)',
  ).run(campaignId, saved.settings.commandId, JSON.stringify(saved));
  // Server-only: the operation JSON and its contract stay unchanged.
  captureSoloStagingEvidence(db, campaignId, saved.settings.commandId, {
    encounterId: saved.selection.encounterId,
    forceIds: [saved.playerForceId, saved.opponentForceId],
    pilotIds: saved.opponentIds,
  });
}
export function closeSoloOperation(
  db: Database.Database,
  campaignId: string,
  commandId: string,
): void {
  if (
    !db.inTransaction ||
    db
      .prepare(
        'UPDATE solo_operation_reviews SET closed=1 WHERE campaign_id=? AND command_id=? AND closed=0',
      )
      .run(campaignId, commandId).changes !== 1
  )
    throw new Error('Operation was already closed');
}
