/**
 * Source-private development matches and their original launch bindings.
 * All writes borrow the encounter transaction.
 * @spec openspec/specs/encounter-system/spec.md
 */
import type Database from 'better-sqlite3';

import type { ICampaignBattleSave } from '@/lib/campaign/battle/campaignBattle';
import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';

import {
  EncounterStatus,
  type IEncounter,
  type IEncounterCampaignMeta,
} from '@/types/encounter';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { isPublishedBattleHistory } from '@/utils/gameplay/battleOpening';

import { encounterSessionEvidenceError } from '../encounter/EncounterLifecycle';
import { hasSoloBinding, hasSoloRegistry } from './SoloCampaignStore';
import { installSoloReceipts } from './SoloSettlementStore';

export interface ISoloBattleRecord {
  readonly campaignId: string;
  readonly ownerId: string;
  readonly launchId: string;
  readonly fingerprint: string;
  readonly encounterId: string;
  readonly matchId: string;
  readonly save: ICampaignBattleSave;
}

function installed(db: Database.Database) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_battles'",
    )
    .get();
}

export function hasSoloBattle(
  db: Database.Database,
  encounterId: string,
  matchId?: string,
): boolean {
  return (
    installed(db) &&
    !!db
      .prepare('SELECT 1 FROM solo_battles WHERE encounter_id=? OR match_id=?')
      .get(encounterId, matchId ?? null)
  );
}

/** Launched rows and match saves commit together. Completed histories
 * are immutable and their encounter row may have since been deleted. */
export function activeSoloBattles(
  db: Database.Database,
  campaignId: string,
): ICampaignBattleSave[] {
  if (!installed(db)) return [];
  const rows = db
    .prepare(`SELECT b.save FROM solo_battles b JOIN encounters e ON e.id=b.encounter_id
    WHERE b.campaign_id=? AND e.status=?`)
    .all(campaignId, EncounterStatus.Launched) as { save: string }[];
  return rows.map((row) => JSON.parse(row.save));
}

/** Only the authenticated scenario creator writes this association.
 * Ordinary encounter edits and clones cannot attach a different source. */
export function bindSoloScenario(
  db: Database.Database,
  encounterId: string,
  meta: IEncounterCampaignMeta,
): void {
  if (!db.inTransaction)
    throw new Error('Scenario creation requires the encounter transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS solo_encounter_sources(
    encounter_id TEXT PRIMARY KEY REFERENCES encounters(id) ON DELETE CASCADE,
    campaign_id TEXT NOT NULL, mission_id TEXT NOT NULL, scenario_id TEXT NOT NULL
  )`);
  db.prepare(
    'INSERT INTO solo_encounter_sources (encounter_id,campaign_id,mission_id,scenario_id) VALUES (?,?,?,?)',
  ).run(encounterId, meta.campaignId, meta.contractId, meta.scenarioId);
}

export function readSoloScenario(
  db: Database.Database,
  encounterId: string,
): IEncounterCampaignMeta | undefined {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solo_encounter_sources'",
      )
      .get()
  )
    return;
  return db
    .prepare(`SELECT campaign_id AS campaignId,mission_id AS contractId,scenario_id AS scenarioId
    FROM solo_encounter_sources WHERE encounter_id=?`)
    .get(encounterId) as IEncounterCampaignMeta | undefined;
}

/** Cancel detaches an abandoned, unlaunched encounter from its scenario.
 * Only the exact source binding goes; a mismatch leaves the row and throws. */
export function unbindSoloScenario(
  db: Database.Database,
  encounterId: string,
  meta: IEncounterCampaignMeta,
): void {
  if (!db.inTransaction)
    throw new Error('Scenario release requires the cancel transaction');
  const removed = db
    .prepare(
      'DELETE FROM solo_encounter_sources WHERE encounter_id=? AND campaign_id=? AND mission_id=? AND scenario_id=?',
    )
    .run(encounterId, meta.campaignId, meta.contractId, meta.scenarioId);
  if (removed.changes !== 1) throw new Error('Scenario binding changed');
}

export function readSoloBattle(
  db: Database.Database,
  campaignId: string,
  ownerId: string,
  key: { launchId: string } | { matchId: string },
): ISoloBattleRecord | undefined {
  if (!installed(db)) return;
  const byLaunch = 'launchId' in key;
  const row = db
    .prepare(`SELECT launch_id AS launchId, fingerprint, encounter_id AS encounterId,
      match_id AS matchId, save FROM solo_battles
      WHERE campaign_id=? AND owner_id=? AND ${byLaunch ? 'launch_id' : 'match_id'}=?`)
    .get(campaignId, ownerId, byLaunch ? key.launchId : key.matchId) as
    | (Omit<ISoloBattleRecord, 'campaignId' | 'ownerId' | 'save'> & {
        save: string;
      })
    | undefined;
  if (!row) return;
  return { ...row, campaignId, ownerId, save: JSON.parse(row.save) };
}

export function insertSoloBattle(
  db: Database.Database,
  record: ISoloBattleRecord,
): void {
  if (!db.inTransaction)
    throw new Error('Solo launch needs an encounter transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS solo_battles (
    campaign_id TEXT NOT NULL,owner_id TEXT NOT NULL,launch_id TEXT NOT NULL,
    fingerprint TEXT NOT NULL,encounter_id TEXT NOT NULL UNIQUE,
    match_id TEXT NOT NULL UNIQUE,save TEXT NOT NULL,
    PRIMARY KEY(campaign_id,launch_id)
  )`);
  installSoloReceipts(db);
  db.prepare(
    'INSERT INTO solo_battles (campaign_id,owner_id,launch_id,fingerprint,encounter_id,match_id,save) VALUES (?,?,?,?,?,?,?)',
  ).run(
    record.campaignId,
    record.ownerId,
    record.launchId,
    record.fingerprint,
    record.encounterId,
    record.matchId,
    JSON.stringify(record.save),
  );
}

export function advanceSoloBattle(
  db: Database.Database,
  previous: ISoloBattleRecord,
  save: ICampaignBattleSave,
): void {
  if (!db.inTransaction)
    throw new Error('Solo action needs an encounter transaction');
  const result = db
    .prepare(`UPDATE solo_battles SET save=? WHERE campaign_id=? AND owner_id=? AND match_id=?
    AND json_extract(save,'$.digest')=?`)
    .run(
      JSON.stringify(save),
      previous.campaignId,
      previous.ownerId,
      previous.matchId,
      previous.save.digest,
    );
  if (result.changes !== 1) throw new Error('Stale battle action');
}

const refusal = 'A verified solo battle is required for campaign house rules';

/** The ordinary encounter and replay-library routes may submit event arrays.
 * They cannot link, replace or finish an owner-bound battle with a client log. */
export function soloEncounterEvidenceError(
  db: Database.Database,
  encounter: IEncounter,
  next: EncounterStatus.Launched | EncounterStatus.Completed,
  matchId: string | undefined,
  events?: readonly IGameEvent[],
): string | undefined {
  const payload = events?.[0]?.payload as IGameCreatedPayload | undefined;
  const stored = installed(db)
    ? (db
        .prepare(
          'SELECT match_id,save FROM solo_battles WHERE encounter_id=? OR match_id=?',
        )
        .get(encounter.id, matchId ?? null) as
        | { match_id: string; save: string }
        | undefined)
    : undefined;
  if (stored) {
    const save: ICampaignBattleSave = JSON.parse(stored.save);
    return stored.match_id === matchId &&
      !encounterSessionEvidenceError(
        encounter.id,
        matchId,
        events,
        next === EncounterStatus.Completed,
      ) &&
      toCanonicalJson(save.events) === toCanonicalJson(events)
      ? undefined
      : refusal;
  }
  if (!isPublishedBattleHistory(matchId ?? '', events ?? [])) return refusal;
  // A reassignment after launch cannot invalidate a linked ordinary game.
  if (next === EncounterStatus.Launched)
    return legacyEncounterLaunchError(
      db,
      encounter,
      payload?.config?.campaignId,
    );
}

/** Shared by the cheap preflight and the final transaction. */
export function legacyEncounterLaunchError(
  db: Database.Database,
  encounter: IEncounter,
  campaignId?: string | null,
): string | undefined {
  if (!hasSoloRegistry(db)) return;
  if (readSoloScenario(db, encounter.id)) return refusal;
  if (
    [campaignId, encounter.campaignMeta?.campaignId].some(
      (id) => id && hasSoloBinding(db, id),
    )
  )
    return refusal;
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='force_assignments'",
      )
      .get() &&
    db
      .prepare(`SELECT 1 FROM force_assignments JOIN solo_campaign_owners USING(campaign_id)
       WHERE force_id IN (?,?) LIMIT 1`)
      .get(
        encounter.playerForce?.forceId ?? null,
        encounter.opponentForce?.forceId ?? null,
      )
  )
    return refusal;
}
